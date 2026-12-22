package replay

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"time"
)

type Request struct {
	Action, User, ID, Month, Currency, Category string
	Limit                                       int64
	To                                          *int64
}

var (
	uuid     = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
	month    = regexp.MustCompile("^[1-9][0-9]{3}-(0[1-9]|1[012])$")
	currency = regexp.MustCompile("^[A-Z]{3}$")
	category = regexp.MustCompile("^[a-z_]{0,40}$")
	invalid  = errors.New("invalid report")
	conflict = errors.New("request already used")
)

const columns = `request_id,to_char(period,'YYYY-MM'),currency,category,policy,revision,limit_cents,spent_cents`

func read(row interface{ Scan(...any) error }) (Report, error) {
	var s Report
	err := row.Scan(&s.ID, &s.Month, &s.Currency, &s.Category, &s.Policy, &s.From, &s.Limit, &s.Spent)
	if err == nil && (s.Spent > maxSafe || s.From > maxSafe) {
		return Report{}, tooLarge
	}
	return s, err
}

// One MVCC statement snapshot for both the current rows and their revision.
// ON CONFLICT waits for a competing save. Read its result in a new snapshot.
const saveSQL = `INSERT INTO replay_reports(user_id,request_id,revision,period,currency,category,limit_cents,spent_cents)
 SELECT $1,$2,coalesce((SELECT revision FROM replay_heads WHERE user_id=$1),0),$3::date,$4,$5,$6,x.total
 FROM (SELECT coalesce(sum(-amount*100),0) total FROM transactions
 WHERE user_id=$1 AND date>=$3::date AND date<$3::date+interval '1 month'
 AND currency=$4 AND NOT pending AND removed_at IS NULL AND transfer_pair IS NULL AND amount<0
 AND coalesce(category_override_id,predicted_category_id)<>'transfer'
 AND ($5='' OR coalesce(category_override_id,predicted_category_id)=$5)) x
 WHERE x.total<=9007199254740991 AND ($5='' OR EXISTS(SELECT 1 FROM categories WHERE id=$5 AND id<>'transfer'))
 ON CONFLICT DO NOTHING`

func Run(ctx context.Context, db *sql.DB, q Request) (any, error) {
	if !uuid.MatchString(q.User) {
		return nil, invalid
	}
	if q.Action == "list" {
		rows, err := db.QueryContext(ctx, "SELECT "+columns+" FROM replay_reports WHERE user_id=$1 ORDER BY saved_at DESC,request_id LIMIT 30", q.User)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		list := []Report{}
		for rows.Next() {
			s, err := read(rows)
			if err != nil {
				return nil, err
			}
			list = append(list, s)
		}
		return list, rows.Err()
	}
	if !uuid.MatchString(q.ID) {
		return nil, invalid
	}
	if q.Action == "save" {
		if !month.MatchString(q.Month) || !currency.MatchString(q.Currency) || !category.MatchString(q.Category) || q.Limit < 1 || q.Limit > maxSafe {
			return nil, invalid
		}
		if _, err := db.ExecContext(ctx, saveSQL, q.User, q.ID, q.Month+"-01", q.Currency, q.Category, q.Limit); err != nil {
			return nil, err
		}
		s, err := read(db.QueryRowContext(ctx, "SELECT "+columns+" FROM replay_reports WHERE user_id=$1 AND request_id=$2", q.User, q.ID))
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalid
		}
		if err != nil {
			return nil, err
		}
		if s.Month != q.Month || s.Currency != q.Currency || s.Category != q.Category || s.Limit != q.Limit {
			return nil, conflict
		}
		return s, nil
	}
	if q.Action != "compare" {
		return nil, invalid
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	s, err := read(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM replay_reports WHERE user_id=$1 AND request_id=$2", q.User, q.ID))
	if err != nil {
		return nil, err
	}
	if s.Policy != "posted-expenses-v1" {
		return nil, conflict
	}
	var head int64
	if err := tx.QueryRowContext(ctx, "SELECT coalesce((SELECT revision FROM replay_heads WHERE user_id=$1),0)", q.User).Scan(&head); err != nil {
		return nil, err
	}
	if q.To != nil {
		if *q.To < s.From || *q.To > head {
			return nil, invalid
		}
		head = *q.To
	}
	rows, err := tx.QueryContext(ctx, `SELECT revision,row_id,before_fact,after_fact FROM replay_events
 WHERE user_id=$1 AND revision>$2 AND revision<=$3 ORDER BY revision,row_id LIMIT 20001`, q.User, s.From, head)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var events []Event
	for rows.Next() {
		if len(events) >= 20000 {
			return nil, tooLarge
		}
		var e Event
		var a, b []byte
		if err := rows.Scan(&e.Revision, &e.Row, &a, &b); err != nil {
			return nil, err
		}
		if a != nil {
			if err := json.Unmarshal(a, &e.Before); err != nil {
				return nil, err
			}
		}
		if b != nil {
			if err := json.Unmarshal(b, &e.After); err != nil {
				return nil, err
			}
		}
		events = append(events, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return Evaluate(s, head, events)
}

func Handler(db *sql.DB, secret string) http.Handler {
	slots := make(chan struct{}, 2)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if len(secret) < 32 || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+secret)) != 1 {
			http.Error(w, "unauthorized", 401)
			return
		}
		var q Request
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
		d.DisallowUnknownFields()
		if d.Decode(&q) != nil || d.Decode(new(any)) != io.EOF {
			http.Error(w, "invalid", 400)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "busy", 503)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		result, err := Run(ctx, db, q)
		if err != nil {
			code := 503
			switch {
			case errors.Is(err, sql.ErrNoRows):
				code = 404
			case errors.Is(err, invalid):
				code = 400
			case errors.Is(err, conflict):
				code = 409
			case errors.Is(err, tooLarge):
				code = 422
			}
			http.Error(w, http.StatusText(code), code)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(result)
	})
}
