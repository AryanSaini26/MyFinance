package syncer

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestTraceDelivery(t *testing.T) {
	got := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		got <- string(body)
	}))
	defer srv.Close()
	ctx, finish := Trace(context.Background(), srv.URL)
	err := fmt.Errorf("private-account")
	startSpan(ctx, "sync.claim")(&err)
	finish(err)
	select {
	case body := <-got:
		if strings.Contains(body, "private") || !strings.Contains(body, "sync.claim") || !strings.Contains(body, "myfinance.sync") || strings.Count(body, "\"code\":2") != 2 {
			t.Fatal("invalid trace")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing OTLP export")
	}
}

func tenants(t *testing.T, db *sql.DB, key []byte, n int, group bool) []scaleItem {
	t.Helper()
	items := make([]scaleItem, n)
	for i := range items {
		it := &items[i]
		it.index = i
		token := fmt.Sprintf("fixture-%d", i)
		if group && i > 0 && i < n-1 {
			it.user = items[0].user
		} else if err := db.QueryRow("INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id", token+"@example.test").Scan(&it.user); err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow("INSERT INTO plaid_items(user_id,plaid_item_id,institution_name,access_token_encrypted) VALUES($1,$2,'test',$3) RETURNING id", it.user, token, encryptTest(t, key, token)).Scan(&it.item); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO sync_state(item_id,cursor,requested,retry_at) VALUES($1,'0',true,now()-$2::int*interval '1 second')", it.item, n-i); err != nil {
			t.Fatal(err)
		}
	}
	return items
}

func TestFairRecovery(t *testing.T) {
	db := integrationDB(t)
	key := []byte(strings.Repeat("a", 32))
	items := tenants(t, db, key, 21, true)
	s := Service{DB: db, Key: key, Provider: burstProvider{1, false}}
	for i := 0; i < 2; i++ {
		if err := s.RecoverOne(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	for _, i := range []int{0, 20} {
		if _, n := state(t, db, items[i].item); n != 1 {
			t.Fatal("quiet tenant did not progress alongside a backlog", i)
		}
	}
}

func TestMillion(t *testing.T) {
	if os.Getenv("MF_MILLION") != "disposable" {
		t.Skip("opt-in 1M test")
	}
	db := integrationDB(t)
	key := []byte(strings.Repeat("a", 32))
	items := tenants(t, db, key, 2000, false)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	start := time.Now()
	var wg sync.WaitGroup
	for lane := 0; lane < 4; lane++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := lane; i < len(items); i += 4 {
				it := items[i]
				s := Service{DB: db, Key: key, Provider: replayFeed{i}}
				if _, err := s.Sync(ctx, it.item, it.user); err != nil {
					t.Error(err)
					return
				}
			}
		}()
	}
	wg.Wait()
	elapsed := time.Since(start)
	var count, correct, published, outstanding int
	err := db.QueryRowContext(ctx, `SELECT count(*),count(*) FILTER (WHERE
 t.user_id=i.user_id AND a.user_id=i.user_id AND a.item_id=i.id AND
 (t.amount*100)::bigint = -(1000*(split_part(i.plaid_item_id,'-',2)::int+1)+split_part(t.plaid_transaction_id,'-',2)::int)),
 (SELECT count(*) FROM sync_publications),
 (SELECT count(*) FROM sync_state WHERE requested OR lease_until IS NOT NULL OR cursor<>'loaded')
 FROM transactions t JOIN accounts a ON a.id=t.account_id JOIN plaid_items i ON t.item_id=i.id`).Scan(&count, &correct, &published, &outstanding)
	if err != nil || count != 1000000 || count != correct || published != 2000 || outstanding != 0 {
		t.Fatal(err, count, correct, published, outstanding)
	}
	t.Logf("MILLION rows=%d publication_s=%.3f rows_s=%.2f validated=%d", count, elapsed.Seconds(), float64(count)/elapsed.Seconds(), correct)
	if elapsed > 12*time.Minute {
		t.Fatal("exceeded 12 minute ingest budget")
	}
}

// Trace boundaries must stay disjoint even when publication returns an error.
// A provider failure does not mean the earlier SQL claim failed.
func TestClaimTraceBoundary(t *testing.T) {
	db := integrationDB(t)
	key := []byte(strings.Repeat("a", 32))
	owners := tenants(t, db, key, 3, false)
	s := Service{DB: db, Key: key, Provider: burstProvider{1, false}}
	instant := func(v any) int64 {
		t.Helper()
		n, err := strconv.ParseInt(v.(string), 10, 64)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	check := func(name string, fail bool, sync func(context.Context) error) {
		t.Helper()
		tr := &trace{id: randomID(16), root: randomID(8)}
		err := sync(context.WithValue(context.Background(), traceKey{}, tr))
		if (err != nil) != fail {
			t.Fatalf("%s: unexpected result %v", name, err)
		}
		want := []string{"sync.claim", "sync.provider"}
		if !fail {
			want = append(want, "sync.publish")
		}
		if len(tr.spans) != len(want) {
			t.Fatalf("%s: expected %d stages, got %d", name, len(want), len(tr.spans))
		}
		for i, stage := range want {
			span := tr.spans[i]
			if span["name"] != stage {
				t.Fatalf("%s: expected %s at %d, got %v", name, stage, i, span["name"])
			}
			if i > 0 && instant(tr.spans[i-1]["endTimeUnixNano"]) > instant(span["startTimeUnixNano"]) {
				t.Fatalf("%s: %s overlaps preceding stage", name, stage)
			}
			if (span["status"].(map[string]int)["code"] == 2) != (fail && stage == "sync.provider") {
				t.Fatalf("%s: wrong status on %s", name, stage)
			}
		}
	}
	check("direct", false, func(ctx context.Context) error {
		_, err := s.Sync(ctx, owners[0].item, owners[0].user)
		return err
	})
	check("recovery", false, s.RecoverOne)
	s.Provider = paymentBatch{fault: true}
	check("failure", true, func(ctx context.Context) error {
		_, err := s.Sync(ctx, owners[2].item, owners[2].user)
		return err
	})
}
