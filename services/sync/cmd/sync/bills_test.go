package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func billID(i int) string { return fmt.Sprintf("61111111-1111-4111-8111-%012d", i) }
func revision(i int) *int { return &i }

func TestBillContract(t *testing.T) {
	cmd := billCommand{User: billID(1), Account: billID(2), Bill: billID(3), Unit: "CAD", Action: "open", Cents: 8000, Expected: revision(0), Operation: billID(4), DueOn: "2027-05-14"}
	if !cmd.valid() {
		t.Fatal("valid request")
	}
	input, _ := json.Marshal(cmd)
	for _, bad := range []string{strings.Replace(string(input), "05-14", "02-30", 1), strings.Replace(string(input), "8000", "-1", 1), strings.Replace(string(input), "8000", "8000.01", 1), strings.Replace(string(input), "8000", "9007199254740992", 1), string(input) + "{}", "{}"} {
		w := httptest.NewRecorder()
		bills(nil)(w, httptest.NewRequest("POST", "/bills", strings.NewReader(bad)))
		if w.Code != 400 {
			t.Fatal(w.Code)
		}
	}
	w := httptest.NewRecorder()
	internal("local", bills(nil))(w, httptest.NewRequest("POST", "/bills", strings.NewReader(string(input))))
	if w.Code != 401 {
		t.Fatal(w.Code)
	}
}

func TestBillReversalPermutations(t *testing.T) {
	// Three independent allocations. All 36 posting and reversal orders conserve cents.
	permutations := [][]int{{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}}
	amounts := []int64{5000, 1000, 2000}
	for _, order := range permutations {
		for _, undo := range permutations {
			s := billSnapshot{billReceipt: billReceipt{Revision: 1, Due: 8000, Unpaid: 8000}}
			paid := int64(0)
			apply := func(c billCommand) {
				r, err := s.next(c)
				if err != nil || r.Unpaid+paid != 8000 {
					t.Fatal(order, undo, r, paid, err)
				}
				s.billReceipt = r
				s.History = append(s.History, billEntry{Action: c.Action, Operation: c.Operation, Target: c.Target, Cents: c.Cents})
			}
			for _, i := range order {
				paid += amounts[i]
				apply(billCommand{Action: "allocate", Cents: amounts[i], Operation: billID(i)})
			}
			for _, i := range undo {
				paid -= amounts[i]
				apply(billCommand{Action: "reverse", Operation: billID(10 + i), Target: billID(i)})
			}
		}
	}
}

func TestBillPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires migrated disposable PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	// The syncer suite truncates its own fixtures in parallel. Use a separate
	// schema on every connection, including concurrent reviewers.
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	bootstrap := stdlib.OpenDB(*cfg)
	defer bootstrap.Close()
	schema := fmt.Sprintf("bill_test_%d", time.Now().UnixNano())
	if _, err = bootstrap.ExecContext(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, e := bootstrap.Exec("DROP SCHEMA " + schema + " CASCADE"); e != nil {
			t.Error(e)
		}
	}()
	cfg.RuntimeParams["search_path"] = schema
	db := stdlib.OpenDB(*cfg)
	defer db.Close()
	for _, file := range []string{"001_initial.sql", "012_bill_allocations.sql"} {
		source, err := os.ReadFile("../../../../database/migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.ExecContext(ctx, string(source)); err != nil {
			t.Fatal(err)
		}
	}
	var owner, account, charge, extra, credit string
	row := func(d *string, q string, args ...any) {
		t.Helper()
		if err := db.QueryRowContext(ctx, q, args...).Scan(d); err != nil {
			t.Fatal(err)
		}
	}
	row(&owner, "INSERT INTO users(email,password_hash) VALUES(gen_random_uuid()::text,'disabled') RETURNING id")
	defer func() {
		for _, table := range []string{"transactions", "accounts", "users"} {
			key := "user_id"
			if table == "users" {
				key = "id"
			}
			if _, e := db.Exec("DELETE FROM "+table+" WHERE "+key+"=$1", owner); e != nil {
				t.Error(e)
			}
		}
	}()
	row(&account, "INSERT INTO accounts(user_id,name,type,currency) VALUES($1,'demo','manual','CAD') RETURNING id", owner)
	for k, p := range map[int]*string{-50: &charge, -40: &extra, 12: &credit} {
		row(p, `INSERT INTO transactions(user_id,account_id,description,source,amount,currency,date) VALUES($1,$2,'synthetic','manual',$3,'CAD','2027-05-14') RETURNING id`, owner, account, k)
	}
	base := billCommand{User: owner, Account: account, Bill: billID(1), Unit: "CAD", Action: "read"}
	open := base
	open.Action = "open"
	open.DueOn = "2027-05-14"
	open.Operation = billID(2)
	open.Expected = revision(0)
	open.Cents = 8000
	check := func(c billCommand, want int64) {
		t.Helper()
		if !c.valid() {
			t.Fatal("invalid", c)
		}
		r, e := c.apply(ctx, db)
		if e != nil || r.(billReceipt).Unpaid != want {
			t.Fatal(r, e, want)
		}
	}
	reject := func(c billCommand, want error) {
		t.Helper()
		_, e := c.apply(ctx, db)
		if !errors.Is(e, want) {
			t.Fatal(c, e, want)
		}
	}
	check(open, 8000)
	first := base
	first.Action = "allocate"
	first.Operation = billID(3)
	first.Expected = revision(1)
	first.Cents = 5000
	first.Posting = charge
	first.Posted = -5000
	check(first, 3000)
	second := first
	second.Operation = billID(4)
	second.Expected = revision(2)
	second.Cents = 1000
	second.Posting = extra
	second.Posted = -4000
	check(second, 2000)
	check(first, 3000)
	other := first
	other.Cents = 150
	reject(other, errBillConflict)
	other.Operation = billID(5)
	reject(other, errBillConflict)
	other.User = billID(9)
	reject(other, sql.ErrNoRows)
	undo := base
	undo.Action = "reverse"
	undo.Operation = billID(6)
	undo.Target = first.Operation
	undo.Expected = revision(3)
	check(undo, 7000)
	double := undo
	double.Expected = revision(4)
	double.Operation = billID(7)
	reject(double, errBillConflict)
	next := open
	next.Operation = billID(8)
	next.Bill = billID(9)
	next.DueOn = "2027-06-14"
	check(next, 8000)
	split := second
	split.Operation = billID(10)
	split.Bill = next.Bill
	split.Expected = revision(1)
	split.Cents = 3001
	reject(split, errBillAmount)
	split.Cents = 3000
	check(split, 5000)
	refund := base
	refund.Action = "refund"
	refund.Cents = 1001
	refund.Target = second.Operation
	refund.Expected = revision(4)
	refund.Posting = credit
	refund.Posted = 1200
	refund.Operation = billID(11)
	reject(refund, errBillAmount)
	refund.Cents = 600
	check(refund, 7600)
	undo.Target = second.Operation
	undo.Expected = revision(5)
	undo.Operation = billID(12)
	reject(undo, errBillConflict)
	undo.Target = refund.Operation
	check(undo, 7000)
	adjust := base
	adjust.Action = "adjust"
	adjust.Expected = revision(6)
	adjust.Cents = 999
	adjust.Operation = billID(13)
	reject(adjust, errBillAmount)
	done := make(chan error, 2)
	for i := 0; i < 2; i++ {
		cmd := adjust
		cmd.Cents = 7000
		cmd.Operation = billID(14 + i)
		go func() { _, e := cmd.apply(ctx, db); done <- e }()
	}
	a, b := <-done, <-done
	if (a == nil) == (b == nil) || !errors.Is(errors.Join(a, b), errBillConflict) {
		t.Fatal(a, b)
	}
	if _, err := db.ExecContext(ctx, "UPDATE transactions SET amount=-41 WHERE id=$1", extra); err != nil {
		t.Fatal(err)
	}
	snapshot, e := base.apply(ctx, db)
	if e != nil {
		t.Fatal(e)
	}
	s := snapshot.(billSnapshot)
	if s.Revision != 7 || !s.NeedsReview || len(s.History) != 7 || s.Unpaid != 6000 || s.DueOn != open.DueOn {
		t.Fatal(s)
	}
	adjust.Expected = revision(7)
	reject(adjust, errBillConflict)
	undo.Expected = revision(7)
	undo.Operation = billID(17)
	undo.Target = second.Operation
	check(undo, 7000)
	var total int
	if e := db.QueryRow("SELECT (sum(amount)*100)::bigint FROM transactions WHERE user_id=$1", owner).Scan(&total); e != nil || total != -7900 {
		t.Fatal(e, total)
	}
}
