package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

const statementBody = `{"user_id":"10000000-0000-0000-0000-000000000001","account_id":"20000000-0000-0000-0000-000000000001","from":"2024-01-01","to":"2024-12-31","currency":"CAD","opening":0,"closing":-1}`

func requestStatement(t *testing.T, db statementReader, body, token string, want int) statementReport {
	t.Helper()
	req := httptest.NewRequest("POST", "/reconcile", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	internal("test", reconcile(db))(w, req)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), "private detail") {
		t.Fatalf("expected %d, got %d %s", want, w.Code, w.Body.String())
	}
	var report statementReport
	if want == http.StatusOK {
		if err := json.Unmarshal(w.Body.Bytes(), &report); err != nil {
			t.Fatal(err)
		}
	}
	return report
}

type unavailableLedger struct{}

func (unavailableLedger) QueryContext(context.Context, string, ...any) (*sql.Rows, error) {
	return nil, errors.New("private detail")
}

func TestReconcileRequests(t *testing.T) {
	requestStatement(t, nil, statementBody, "wrong", 401)
	// A valid leap-year period reaches the database. Its errors stay private.
	requestStatement(t, unavailableLedger{}, statementBody, "test", 503)
	for _, invalid := range []string{
		`{}`, statementBody + ` {}`, statementBody + strings.Repeat(" ", 2048),
		strings.Replace(statementBody, `"opening":0,`, "", 1),
		strings.Replace(statementBody, `"opening":0`, `"opening":null`, 1),
		strings.Replace(statementBody, `"closing":-1`, `"closing":-1.1`, 1),
		strings.Replace(statementBody, `"closing":-1`, `"closing":9007199254740992`, 1),
		strings.Replace(statementBody, `"closing"`, `"extra":0,"closing"`, 1),
		strings.Replace(statementBody, "2024-12-31", "2025-01-01", 1),
		strings.Replace(statementBody, "2024-12-31", "2023-12-31", 1),
		strings.Replace(statementBody, "2024-12-31", "2024-02-30", 1),
		strings.Replace(statementBody, "CAD", "EUR", 1),
		strings.Replace(statementBody, "20000000", "invalid", 1),
		strings.Replace(statementBody, "10000000", "invalid", 1),
	} {
		requestStatement(t, nil, invalid, "test", 400)
	}
}

func TestReconcileExactTotals(t *testing.T) {
	r := statementReport{Opening: -1}
	if err := r.addDay("2026-01-01", 2, maxStatementCents, maxStatementCents); err != nil || r.Computed != -1 || r.Net != 0 ||
		r.Daily[0].Credits != maxStatementCents || r.Daily[0].Debits != maxStatementCents {
		t.Fatal(r, err)
	}
	if err := r.addDay("2026-01-02", 2, 1, 1); !errors.Is(err, errStatementRange) {
		t.Fatal("unsafe gross totals hidden by a zero net")
	}
	r = statementReport{Opening: maxStatementCents}
	if err := r.addDay("2026-01-01", 1, 1, 0); !errors.Is(err, errStatementRange) {
		t.Fatal("unsafe daily balance")
	}
}

func TestReconcilePostgreSQL(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires migrated disposable PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// Keep the synthetic owners, their balances and all ledger events private to this test.
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.ExecContext(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO users(id,email,password_hash) VALUES
	('10000000-0000-0000-0000-000000000001','statement-a@example.test','disabled'),
	('10000000-0000-0000-0000-000000000002','statement-b@example.test','disabled')`)
	exec(`INSERT INTO accounts(id,user_id,name,type,currency,current_balance) VALUES
	('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','One','depository','CAD',99),
	('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','Two','depository','CAD',0),
	('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','Other','depository','CAD',0)`)
	exec(`INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency,pending,transfer_pair)
	SELECT a.user_id,a.id,'manual',x.note,x.day::date,x.amount,x.currency,x.pending,
	       CASE WHEN x.note='Transfer' THEN '30000000-0000-0000-0000-000000000001'::uuid END
	FROM accounts a JOIN (VALUES
	('One','Before', '2023-12-31',900,'CAD',false),
	('One','Pay', '2024-01-01',50.01,'CAD',false),
	('One','Transfer', '2024-01-02',-8,'CAD',false),
	('Two','Transfer', '2024-01-02',8,'CAD',false),
	('One','Purchase', '2024-01-02',-10.20,'CAD',false),
	('One','Reversal', '2024-01-02',10.20,'CAD',false),
	('One','Hold', '2024-01-03',-10,'CAD',true),
	('One','Voided', '2024-01-03',-99,'USD',false),
	('One','Fee', '2024-12-31',-10.20,'CAD',false),
	('One','After', '2025-01-01',500,'CAD',false),
	('Other','Foreign', '2024-01-02',777,'CAD',false)
	) AS x(name,note,day,amount,currency,pending) ON a.name=x.name
	WHERE a.id IN ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003')`)
	query := func(body string, status int) statementReport {
		t.Helper()
		return requestStatement(t, tx, body, "test", status)
	}
	body := strings.Replace(statementBody, `"closing":-1`, `"closing":3181`, 1)
	query(strings.Replace(body, "10000000-0000-0000-0000-000000000001", "10000000-0000-0000-0000-000000000002", 1), 404)
	query(strings.Replace(body, "20000000", "40000000", 1), 404)
	query(body, 409) // A posted USD entry conflicts with the CAD account.
	exec(`UPDATE transactions SET removed_at=now() WHERE account_id='20000000-0000-0000-0000-000000000001' AND description='Voided'`)
	query(strings.Replace(body, "CAD", "USD", 1), 409)
	r := query(body, 200)
	want := []statementDay{
		{Date: "2024-01-01", Count: 1, Credits: 5001, Net: 5001, Balance: 5001},
		// The charge and reversal cancel in net cash, but both gross amounts remain visible.
		{Date: "2024-01-02", Count: 3, Credits: 1020, Debits: 1820, Net: -800, Balance: 4201},
		{Date: "2024-12-31", Count: 1, Debits: 1020, Net: -1020, Balance: 3181},
	}
	if !r.Matched || r.Difference != 0 || r.Credits != 6021 || r.Debits != 2840 || r.Count != 5 || r.Net != 3181 || r.Computed != 3181 || !slices.Equal(r.Daily, want) || r.Scope == "" {
		t.Fatalf("unexpected report %+v", r)
	}
	if r.PostingVersions != nil {
		t.Fatal("aggregate response included posting evidence")
	}
	detailed := strings.Replace(body, `"opening":0`, `"opening":0,"compare_postings":true`, 1)
	// A disconnect may commit after the web account check but before the
	// worker reads it. Neither mode should return a now-inactive statement.
	exec(`UPDATE accounts SET active=false WHERE id='20000000-0000-0000-0000-000000000001'`)
	query(body, 404)
	query(detailed, 404)
	exec(`UPDATE accounts SET active=true WHERE id='20000000-0000-0000-0000-000000000001'`)
	snapshot := query(detailed, 200)
	if !slices.Equal(snapshot.Daily, r.Daily) || len(snapshot.PostingVersions) != 3 || len(snapshot.PostingVersions["2024-01-02"]) != 64 {
		t.Fatal("detailed account snapshot", snapshot)
	}
	// Move a dollar between two expenses. Counts, net and gross totals stay equal.
	exec(`UPDATE transactions SET amount=amount+CASE description WHEN 'Transfer' THEN -1 ELSE 1 END
 WHERE account_id='20000000-0000-0000-0000-000000000001' AND description IN ('Transfer','Purchase')`)
	changed := query(detailed, 200)
	if !slices.Equal(changed.Daily, r.Daily) || changed.PostingVersions["2024-01-02"] == snapshot.PostingVersions["2024-01-02"] ||
		changed.PostingVersions["2024-01-01"] != snapshot.PostingVersions["2024-01-01"] {
		t.Fatal("changed split did not affect exactly one day", changed)
	}
	overdraft := strings.NewReplacer(`"opening":0`, `"opening":-5000`, `"closing":3181`, `"closing":-1819`).Replace(body)
	if r = query(overdraft, 200); !r.Matched || r.Computed != -1819 || r.Daily[0].Balance != 1 {
		t.Fatal("signed opening", r)
	}
	exec(`UPDATE transactions SET amount=-10.19 WHERE account_id='20000000-0000-0000-0000-000000000001' AND description='Fee'`)
	if r = query(body, 200); r.Matched || r.Difference != 1 || r.Count != 5 {
		t.Fatal("correction", r)
	}
	exec(`UPDATE transactions SET pending=false WHERE account_id='20000000-0000-0000-0000-000000000001' AND description='Hold'`)
	if r = query(body, 200); r.Difference != -999 || r.Count != 6 {
		t.Fatal("settled hold", r)
	}
	empty := strings.Replace(strings.Replace(body, "2024-01-01", "2024-02-29", 1), "2024-12-31", "2024-02-29", 1)
	if r = query(empty, 200); r.Count != 0 || r.Computed != 0 || r.Difference != -3181 || r.Daily == nil || len(r.Daily) != 0 {
		t.Fatal("empty period", r)
	}
	query(strings.Replace(empty, `"opening":0`, `"opening":-9007199254740991`, 1), 422)
	exec(`UPDATE transactions SET amount=90071992547409.92 WHERE account_id='20000000-0000-0000-0000-000000000001' AND description='Pay'`)
	query(body, 422)
	// The database can also represent a day's total larger than a Go int64.
	exec(`INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency)
	SELECT user_id,id,'manual','Large credit','2024-01-01',9999999999999999.99,'CAD'
	FROM accounts CROSS JOIN generate_series(1,10) WHERE id='20000000-0000-0000-0000-000000000001'`)
	query(body, 422)
}
