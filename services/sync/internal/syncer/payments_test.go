package syncer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"regexp"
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

// The exporter writes canonical USD strings for a numeric(18,2) column.
// Individual rows fit, but the sum across the sample can exceed int64.
var paymentAmount = regexp.MustCompile(`^-?(0|[1-9][0-9]{0,15})\.[0-9]{2}$`)

// Read exactly the bytes that will be replayed. Row count and net amount alone
// miss reordering, offsetting changes, and substitution of a different date.
func paymentRecords(data, manifest []byte) ([][]string, error) {
	var source struct {
		Digest string   `json:"normalized_sha256"`
		Rows   int      `json:"rows"`
		First  string   `json:"first"`
		Last   string   `json:"last"`
		Days   int      `json:"days"`
		Net    *big.Int `json:"net_cents"`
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
	// Verify the independent Python summary before any replay writes. The
	// upstream query sorts date text, so neither endpoint is necessarily the
	// chronological minimum or maximum. Equal rows both contribute to net.
	days := make(map[string]struct{})
	first, last := rows[0][0], rows[0][0]
	var total, cents big.Int
	for i, row := range rows {
		date, amount := row[0], row[1]
		if _, err := time.Parse(time.DateOnly, date); err != nil || strings.HasPrefix(date, "0000-") {
			return nil, fmt.Errorf("invalid payment date at row %d", i+1)
		}
		if !paymentAmount.MatchString(amount) || amount == "-0.00" {
			return nil, fmt.Errorf("invalid normalized payment at row %d", i+1)
		}
		if _, ok := cents.SetString(strings.Replace(amount, ".", "", 1), 10); !ok {
			return nil, fmt.Errorf("invalid cents at row %d", i+1)
		}
		total.Add(&total, &cents)
		first = min(first, date)
		last = max(last, date)
		days[date] = struct{}{}
	}
	if source.First != first || source.Last != last || source.Days != len(days) {
		return nil, errors.New("payment date coverage differs from manifest")
	}
	if source.Net == nil || total.Cmp(source.Net) != 0 {
		return nil, errors.New("payment net cents differ from manifest")
	}
	return rows, nil
}

func TestPaymentRecords(t *testing.T) {
	const data = "2026-05-07,9.00\r\n2026-05-07,9.00\r\n2026-05-08,-3.00\r\n"
	manifest := func(text string, n int) []byte {
		return []byte(fmt.Sprintf(`{"normalized_sha256":"%x","rows":%d,"first":"2026-05-07","last":"2026-05-08","days":2,"net_cents":1500}`, sha256.Sum256([]byte(text)), n))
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

func TestPaymentRecordsSummary(t *testing.T) {
	// The first and last observations are intentionally not the date bounds.
	const day = "2024-02-29"
	makeProof := func(csv string) string {
		return fmt.Sprintf(`{"normalized_sha256":"%x","rows":4,"first":"2023-12-31","last":"2025-01-01","days":3,"net_cents":0}`, sha256.Sum256([]byte(csv)))
	}
	const text = day + ",0.01\n2025-01-01,9.00\n2023-12-31,-9.01\n" + day + ",0.00\n"
	proof := makeProof(text)
	if _, err := paymentRecords([]byte(text), []byte(proof)); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ field, from, to string }{
		{"minimum", "2023-12-31", "2024-02-29"},
		{"maximum", "2025-01-01", "2025-01-02"},
		{"distinct days", `"days":3`, `"days":4`},
		{"one cent", `"net_cents":0`, `"net_cents":1`},
		{"missing total", `,"net_cents":0`, ""},
	} {
		t.Run(tc.field, func(t *testing.T) {
			if _, err := paymentRecords([]byte(text), []byte(strings.Replace(proof, tc.from, tc.to, 1))); err == nil {
				t.Fatal("accepted mismatched summary")
			}
		})
	}
	for _, amount := range []string{"-0.00", "00.00", "0.000", "+0.00", "0e0", "10000000000000000.00"} {
		bad := strings.Replace(text, ",0.00", ","+amount, 1)
		if _, err := paymentRecords([]byte(bad), []byte(makeProof(bad))); err == nil || !strings.Contains(err.Error(), "invalid normalized payment") {
			t.Fatalf("accepted noncanonical amount %q: %v", amount, err)
		}
	}
	badDay := strings.ReplaceAll(text, day, "2023-02-29")
	if _, err := paymentRecords([]byte(badDay), []byte(makeProof(badDay))); err == nil {
		t.Fatal("accepted invalid leap day")
	}
	large := strings.Repeat(day+",9999999999999999.99\n", 10)
	largeProof := fmt.Sprintf(`{"normalized_sha256":"%x","rows":10,"first":"%s","last":"%s","days":1,"net_cents":9999999999999999990}`, sha256.Sum256([]byte(large)), day, day)
	if _, err := paymentRecords([]byte(large), []byte(largeProof)); err != nil {
		t.Fatal(err)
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
