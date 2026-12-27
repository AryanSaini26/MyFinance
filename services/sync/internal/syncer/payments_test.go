package syncer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

type paymentBatch struct {
	rows        []Transaction
	slow, fault bool
}

func (p paymentBatch) Fetch(ctx context.Context, token, cursor string) (Page, error) {
	if p.fault {
		return Page{}, errors.New("controlled provider failure")
	}
	if p.slow {
		time.Sleep(2100 * time.Millisecond)
	}
	a := account()
	a.Balances.Currency = "USD"
	return Page{NextCursor: cursor + "x", Accounts: []Account{a}, Added: p.rows}, nil
}

// Read exactly the bytes that will be replayed. Row count and net amount alone
// miss reordering, offsetting changes, and substitution of a different date.
func paymentRecords(data, manifest []byte) ([][]string, error) {
	var source struct {
		Digest string `json:"normalized_sha256"`
		Rows   int    `json:"rows"`
	}
	if err := json.Unmarshal(manifest, &source); err != nil {
		return nil, fmt.Errorf("payment manifest: %w", err)
	}
	if fmt.Sprintf("%x", sha256.Sum256(data)) != source.Digest {
		return nil, errors.New("normalized payments differ from the source manifest")
	}
	reader := csv.NewReader(bytes.NewReader(data))
	reader.FieldsPerRecord = 2
	rows, err := reader.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("payment CSV: %w", err)
	}
	if source.Rows != len(rows) || len(rows) == 0 {
		return nil, fmt.Errorf("manifest describes %d payments, received %d", source.Rows, len(rows))
	}
	return rows, nil
}

func TestPaymentRecords(t *testing.T) {
	const data = "2026-05-07,9.00\r\n2026-05-07,9.00\r\n2026-05-08,-3.00\r\n"
	manifest := func(text string, n int) []byte {
		return []byte(fmt.Sprintf(`{"normalized_sha256":"%x","rows":%d}`, sha256.Sum256([]byte(text)), n))
	}
	proof := manifest(data, 3)
	rows, err := paymentRecords([]byte(data), proof)
	if err != nil || len(rows) != 3 || rows[0][1] != rows[1][1] || rows[2][1] != "-3.00" {
		t.Fatalf("equal payments and negative adjustments must survive: %v, %v", rows, err)
	}
	for _, tc := range []struct {
		name, text string
		source     []byte
	}{
		{"offsetting edits", "2026-05-07,8.99\r\n2026-05-07,9.01\r\n2026-05-08,-3.00\r\n", proof},
		{"different day", strings.Replace(data, "05-07", "05-09", 1), proof},
		{"wrong count", data, manifest(data, 2)},
		{"extra field", "1,2,3\n", manifest("1,2,3\n", 1)},
		{"missing digest", data, []byte(`{"rows":3}`)},
		{"incomplete manifest", data, []byte("{")},
		{"empty", "", manifest("", 0)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := paymentRecords([]byte(tc.text), tc.source); err == nil {
				t.Fatal("accepted inconsistent payment evidence")
			}
		})
	}
}

func TestChicagoReplay(t *testing.T) {
	path := os.Getenv("MF_PAYMENTS")
	endpoint := os.Getenv("MF_TEST_TEMPO")
	if path == "" || endpoint == "" {
		t.Skip("requires disposable replay stack")
	}
	if os.Getenv("GITHUB_ACTIONS") != "true" || !strings.Contains(os.Getenv("TEST_DATABASE_URL"), "@127.0.0.1:5432/myfinance_test") {
		t.Fatal("use the disposable runner database")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	manifest, err := os.ReadFile(filepath.Join(filepath.Dir(path), "source.json"))
	if err != nil {
		t.Fatal(err)
	}
	records, err := paymentRecords(data, manifest)
	if err != nil {
		t.Fatal(err)
	}
	if len(records) < 1000 || len(records) > 50000 {
		t.Fatalf("unexpected payment count: %d", len(records))
	}
	t.Logf("Verified normalized CSV for %d source payments", len(records))
	db := integrationDB(t)
	key := []byte(strings.Repeat("a", 32))
	owner := tenants(t, db, key, 1, false)[0]
	call := func(p paymentBatch) error {
		s := Service{DB: db, Key: key, Provider: p}
		ctx, end := Trace(context.Background(), endpoint)
		_, err := s.Sync(ctx, owner.item, owner.user)
		end(err)
		return err
	}
	if call(paymentBatch{fault: true}) == nil {
		t.Fatal("provider failure unexpectedly succeeded")
	}
	initial, n := state(t, db, owner.item)
	if n != 0 {
		t.Fatal("published partial batch")
	}
	start := time.Now()
	var batches int
	for pass := 0; pass < 2; pass++ {
		for i := 0; i < len(records); i += 500 {
			p := paymentBatch{slow: pass == 0 && i == 0}
			for j := i; j < min(i+500, len(records)); j++ {
				row := records[j]
				entry := txEntry(strconv.Itoa(j), row[1])
				entry.Date = row[0]
				entry.Currency = "USD"
				entry.Description = "Municipal disbursement"
				p.rows = append(p.rows, entry)
			}
			if err := call(p); err != nil {
				t.Fatal(err)
			}
			batches++
		}
		if cursor, _ := state(t, db, owner.item); cursor != initial+strings.Repeat("x", batches) {
			t.Fatal("payment cursor does not match committed batches")
		}
		var events int
		if err := db.QueryRow("SELECT count(*) FROM ledger_changes").Scan(&events); err != nil || events != len(records) {
			t.Fatal("ledger events", events, err)
		}
		// Counts alone could hide a missing effect paired with a duplicate.
		var covered, publications int
		err := db.QueryRow(`SELECT count(DISTINCT e.transaction_id),
          (SELECT count(*) FROM sync_publications WHERE item_id=$1)
          FROM ledger_changes e JOIN transactions t ON e.transaction_id=t.id
          WHERE t.item_id=$1 AND e.user_id=t.user_id AND e.amount=t.amount
          AND e.currency=t.currency AND e.state NOT IN ('Removed','Pending')`, owner.item).Scan(&covered, &publications)
		if err != nil || covered != len(records) || publications != batches {
			t.Fatalf("effect coverage=%d publications=%d expected=%d/%d err=%v", covered, publications, len(records), batches, err)
		}
		rows, err := db.Query(`SELECT plaid_transaction_id,to_char(date,'YYYY-MM-DD'),(-amount)::text,currency,user_id,item_id FROM transactions ORDER BY plaid_transaction_id::int`)
		if err != nil {
			t.Fatal(err)
		}
		n := 0
		for rows.Next() {
			var id, d, a, c, u, it string
			if err := rows.Scan(&id, &d, &a, &c, &u, &it); err != nil {
				t.Fatal(err)
			}
			if n >= len(records) || id != strconv.Itoa(n) || d != records[n][0] || a != records[n][1] || c != "USD" || u != owner.user || it != owner.item {
				t.Fatalf("mismatch in row %d", n)
			}
			n++
		}
		if rows.Err() != nil || n != len(records) {
			t.Fatal(rows.Err(), n)
		}
		rows.Close()
		t.Logf("PAYMENTS pass=%d rows=%d events=%d cumulative_batches=%d elapsed_s=%.3f mismatches=0", pass+1, n, events, batches, time.Since(start).Seconds())
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(exports) > 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond * 10)
	}
	if len(exports) > 0 {
		t.Fatal(fmt.Errorf("export timeout"))
	}
}
