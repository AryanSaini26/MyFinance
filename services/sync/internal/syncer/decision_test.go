package syncer

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"myfinance/sync/internal/replay"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

const owner = "10000000-0000-4000-8000-000000000001"
const rid = "10000000-0000-4000-8000-000000000002"

func TestDecision(t *testing.T) {
	db := integrationDB(t)
	ctx := context.Background()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO users(id,email,password_hash) VALUES ('` + owner + `','demo@example.invalid','fixture');
 INSERT INTO accounts(id,user_id,name,type,currency) SELECT id,id,'Sample','checking','CAD' FROM users;
 INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount)
 SELECT id,id,'manual',d,'2026-11-28','CAD',v FROM users CROSS JOIN (VALUES ('base',-800),('tip',-60),('discount',-100)) x(d,v)`)
	save := replay.Request{Action: "save", User: owner, ID: rid, Month: "2026-11", Currency: "CAD", Limit: 100000}
	run := func(q replay.Request) any {
		t.Helper()
		x, e := replay.Run(ctx, db, q)
		if e != nil {
			t.Fatal(e)
		}
		return x
	}
	snapshot := run(save).(replay.Report)
	if snapshot.From != 1 || snapshot.Spent != 96000 {
		t.Fatal(snapshot)
	}
	compare := replay.Request{Action: "compare", User: owner, ID: rid}
	now := func() replay.Comparison { t.Helper(); return run(compare).(replay.Comparison) }
	const late = `INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount,import_key)
 SELECT id,id,'manual','late','2026-11-30','CAD',-84,'late' FROM users ON CONFLICT DO NOTHING`
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec(late); err != nil {
		t.Fatal(err)
	}
	if v := now(); v.To != 1 || v.Revised != 96000 {
		t.Fatal(v)
	}
	if err = tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	if now().To != 1 {
		t.Fatal("rollback leaked")
	}
	exec(late)
	exec(late)
	exec("UPDATE transactions SET amount=-72 WHERE description='tip'")
	exec("UPDATE transactions SET amount=-88 WHERE description='discount'")
	if run(save).(replay.Report) != snapshot {
		t.Fatal("retry moved report")
	}
	bad := save
	bad.Limit++
	if _, e := replay.Run(ctx, db, bad); e == nil {
		t.Fatal("id reused")
	}
	other := compare
	other.User = rid
	if _, e := replay.Run(ctx, db, other); !errors.Is(e, sql.ErrNoRows) {
		t.Fatal("owner filter", e)
	}
	out := now()
	if out.Revised != 104400 || out.FirstFlip != 2 || out.To != 4 || len(out.Groups) != 3 || !out.Groups[0].Necessary || out.Groups[1].Necessary || out.Groups[2].Necessary {
		t.Fatalf("%+v", out)
	}
	// Independent scenarios from the same synthetic ledger. Strip all identifiers.
	demo := []any{}
	export := func(title string, v replay.Comparison) {
		var rows []any
		for _, g := range v.Groups {
			x := g.Changes[0]
			rows = append(rows, map[string]any{"label": map[int64]string{2: "Late purchase", 3: "Tip added", 4: "Price correction"}[x.Revision], "delta": g.Delta, "necessary": g.Necessary, "revision": x.Revision})
		}
		demo = append(demo, map[string]any{"title": title, "start": v.Spent, "limit": v.Limit, "end": v.Revised, "first": v.FirstFlip, "from": v.From, "to": v.To, "rows": rows})
	}
	export("Over budget", out)
	pin := compare
	rev := int64(2)
	pin.To = &rev
	if x := run(pin).(replay.Comparison); x.Revised != 104400 || len(x.Groups) != 1 {
		t.Fatal(x)
	}
	rev = 5
	if _, e := replay.Run(ctx, db, pin); e == nil {
		t.Fatal("future accepted")
	}
	// The other two reports must use actual saved snapshots as well.
	exec("DELETE FROM users")
	exec(`INSERT INTO users(id,email,password_hash) VALUES ('` + owner + `','demo@example.invalid','fixture');
 INSERT INTO accounts(id,user_id,name,type,currency) SELECT id,id,'Sample','checking','CAD' FROM users;
 INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount)
 SELECT id,id,'manual',d,'2026-11-28','CAD',v FROM users CROSS JOIN (VALUES ('base',-800),('tip',-60),('discount',-100)) x(d,v)`)
	save.Limit = 120000
	run(save)
	exec(late)
	export("Still under", now())
	save.ID = "10000000-0000-4000-8000-000000000003"
	compare.ID = save.ID
	save.Limit = 105000
	run(save)
	exec("UPDATE transactions SET amount=-72 WHERE description='tip'")
	exec("UPDATE transactions SET amount=-88 WHERE description='discount'")
	v := now()
	if v.FirstFlip != 3 || v.Revised != 104400 || len(v.Groups) != 2 {
		t.Fatal(v)
	}
	export("Net zero", v)
	data, err := json.MarshalIndent(demo, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	path := "../../../../verification/decision/demo.json"
	if os.Getenv("MF_EXPORT_DEMO") == "1" {
		if err := os.WriteFile(path, data, 0644); err != nil {
			t.Fatal(err)
		}
	} else if expected, e := os.ReadFile(path); e != nil || string(expected) != string(data) {
		t.Fatal("demo drift", e)
	}
	exec("UPDATE transactions SET date='2026-12-02' WHERE description='late'")
	if v := now(); v.Revised != 96000 || v.Groups[2].Changes[0].Before.Date != "2026-11-30" {
		t.Fatal(v)
	}
	exec("BEGIN;UPDATE transactions SET amount=-2000 WHERE description='base';UPDATE transactions SET amount=-800 WHERE description='base';COMMIT")
	if v := now(); v.To != 6 || v.Revised != 96000 {
		t.Fatal(v)
	}
	exec("DELETE FROM transactions WHERE description='base'")
	if v := now(); v.Revised != 16000 {
		t.Fatal(v)
	}
	if len(run(replay.Request{Action: "list", User: owner}).([]replay.Report)) != 2 {
		t.Fatal("missing reports")
	}
	token := strings.Repeat("a", 32)
	h := replay.Handler(db, token)
	for _, tc := range []struct {
		key, body string
		status    int
	}{{"", "{}", 401}, {token, "{}{}", 400}, {token, `{"Action":"list","User":"` + owner + `"}`, 200}} {
		req := httptest.NewRequest("POST", "/replay", strings.NewReader(tc.body))
		req.Header.Set("Authorization", "Bearer "+tc.key)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != tc.status {
			t.Fatal(rec.Code)
		}
	}
	// Reuse the last writer's numeric xid as might occur on a different
	// cluster after a logical restore. The new edits share one new revision.
	beforeRestore := now()
	exec(`BEGIN;
 UPDATE replay_heads SET writer=pg_current_xact_id();
 UPDATE transactions SET amount=-73 WHERE description='tip';
 SAVEPOINT partial;
 UPDATE transactions SET amount=-74 WHERE description='tip';
 RELEASE SAVEPOINT partial;
 COMMIT`)
	if got := now(); got.To != beforeRestore.To+1 || got.Revised != beforeRestore.Revised+200 {
		t.Fatal("xid reused across clusters", got)
	}
	old := compare
	old.To = &beforeRestore.To
	if run(old).(replay.Comparison).Revised != beforeRestore.Revised {
		t.Fatal("prior revision changed")
	}
	exec("DELETE FROM users")
	var n int
	if e := db.QueryRow("SELECT (SELECT count(*) FROM replay_reports)+(SELECT count(*) FROM replay_heads)+(SELECT count(*) FROM replay_events)").Scan(&n); e != nil || n != 0 {
		t.Fatal("purge", e, n)
	}
}
