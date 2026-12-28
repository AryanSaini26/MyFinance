package syncer

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"math/big"
	"regexp"
	"time"
)

var ErrBusy = errors.New("item is already syncing")
var ErrNotFound = errors.New("active item not found")

type Service struct {
	Pressure *Pressure
	DB       *sql.DB
	Provider Provider
	Key      []byte
	Pause    SleepFunc
}
type Result struct {
	Added    int `json:"added"`
	Modified int `json:"modified"`
	Removed  int `json:"removed"`
	Pages    int `json:"pages"`
}

func ParseKey(value string) ([]byte, error) {
	key, err := hex.DecodeString(value)
	if err != nil || len(key) != 32 {
		return nil, errors.New("TOKEN_ENCRYPTION_KEY must be 32 bytes in hex")
	}
	return key, nil
}
func Decrypt(key []byte, value string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(value)
	if err != nil || len(data) < 28 {
		return "", errors.New("invalid encrypted token")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	plain, err := gcm.Open(nil, data[:12], data[12:], nil)
	if err != nil {
		return "", errors.New("token decryption failed")
	}
	return string(plain), nil
}

var amountPattern = regexp.MustCompile(`^-?\d+(?:\.\d{1,2})?$`)

// Decimal strings avoid float rounding between JSON and PostgreSQL numeric.
func Amount(value string, invert bool) (string, error) {
	if !amountPattern.MatchString(value) {
		return "", errors.New("invalid two-decimal amount")
	}
	r, ok := new(big.Rat).SetString(value)
	if !ok {
		return "", errors.New("invalid amount")
	}
	if invert {
		r.Neg(r)
	}
	return r.FloatString(2), nil
}

// Requeue only a stopped item whose owner and failed lease fence still match.
// Retrying an old operator request must not revive a later failure.
func (s *Service) Requeue(ctx context.Context, item, user string, fence int64) (bool, error) {
	result, err := s.DB.ExecContext(ctx, `UPDATE sync_state AS s
 SET requested=true, retry_at=now(), failures=0, dead_lettered_at=NULL, last_error=NULL
 FROM plaid_items AS i WHERE i.id=s.item_id AND i.id=$1 AND i.user_id=$2 AND i.status='active'
 AND s.fence=$3 AND s.dead_lettered_at IS NOT NULL AND s.lease_until IS NULL AND NOT s.requested`, item, user, fence)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n == 1, err
}

func (s *Service) Sync(ctx context.Context, item, user string) (out Result, outcome error) {
	// A single row transition either grants a fenced lease or preserves
	// one durable follow-up. A caller without capacity still queues intent.
	// Existing active leases and their fences must survive a duplicate.
	// Explicit requests override provider backoff. Recovery never does.
	const lock = `WITH locked AS (
 SELECT s.item_id,i.user_id,i.access_token_encrypted,s.requested,s.retry_at,s.failures,
        $3::boolean AND (s.lease_until IS NULL OR s.lease_until<=now()) AS take
 FROM sync_state s JOIN plaid_items i ON i.id=s.item_id
 WHERE i.id=$1 AND i.user_id=$2 AND i.status='active'
 FOR NO KEY UPDATE OF s`
	const apply = `
 ), changed AS (
 UPDATE sync_state s SET requested=NOT l.take, retry_at=now(), failures=0, dead_lettered_at=NULL,
        lease_until=CASE WHEN l.take THEN now()+interval '2 minutes' ELSE s.lease_until END,
        fence=s.fence+l.take::int
 FROM locked l WHERE s.item_id=l.item_id
 AND (l.take OR NOT l.requested OR l.failures>0 OR l.retry_at>now())
 RETURNING s.item_id,s.cursor,s.fence
 )
 SELECT l.item_id,l.user_id,l.take AND c.item_id IS NOT NULL,
        CASE WHEN l.take THEN l.access_token_encrypted ELSE '' END,coalesce(c.cursor,''),coalesce(c.fence,0)
 FROM locked l LEFT JOIN changed c USING(item_id)`
	endClaim := startClaimSpan(ctx, &outcome)
	defer endClaim()
	started := time.Now()
	// PostgreSQL may normalize the input UUID when scanning the result.
	reservation := item
	admit := s.Pressure == nil || s.Pressure.reserve(reservation)
	var claimed bool
	var encrypted, start string
	var fence int64
	scan := func(row *sql.Row) error {
		return row.Scan(&item, &user, &claimed, &encrypted, &start, &fence)
	}
	var err error
	if admit {
		// A blocked autocommit statement can resume after the client times out.
		// Take the uncontended path in one trip. A waiter must acknowledge its
		// claim inside a cancellable transaction before PostgreSQL can commit it.
		err = scan(s.DB.QueryRowContext(ctx, lock+" SKIP LOCKED"+apply, item, user, true))
		if errors.Is(err, sql.ErrNoRows) {
			var tx *sql.Tx
			tx, err = s.DB.BeginTx(ctx, nil)
			if err == nil {
				defer tx.Rollback()
				err = scan(tx.QueryRowContext(ctx, lock+apply, item, user, true))
				if err == nil {
					err = tx.Commit()
				}
			}
		}
		if s.Pressure != nil {
			s.Pressure.resolve(reservation, err == nil && claimed)
		}
	} else {
		err = s.Pressure.queueOnly(ctx, intentKey{s.DB, item, user}, func(c *sql.Conn) error { return scan(c.QueryRowContext(ctx, lock+apply, item, user, false)) })
	}
	if errors.Is(err, sql.ErrNoRows) {
		return Result{}, ErrNotFound
	}
	if err != nil {
		return Result{}, err
	}
	if !claimed {
		return Result{}, ErrBusy
	}
	if s.Pressure != nil {
		defer func() { s.Pressure.leave(time.Since(started), outcome) }()
	}
	endClaim()
	return s.publishClaim(ctx, item, user, encrypted, start, fence)
}

// RecoverOne claims an unlocked item and advances its fence in one statement.
// The row lock ends before provider I/O. A skipped request stays queued.
func (s *Service) RecoverOne(ctx context.Context) error {
	_, err := s.runClaim(ctx, true, "", "")
	return err
}

func (s *Service) claim(ctx context.Context, item, user string) (Result, error) {
	return s.runClaim(ctx, false, item, user)
}

func (s *Service) runClaim(ctx context.Context, recovery bool, item, user string) (out Result, outcome error) {
	endClaim := startClaimSpan(ctx, &outcome)
	defer endClaim()
	idle := false
	if s.Pressure != nil {
		if !s.Pressure.enter() {
			return Result{}, ErrBusy
		}
		started := time.Now()
		defer func() {
			if idle {
				s.Pressure.releaseIdle()
				return
			}
			s.Pressure.leave(time.Since(started), outcome)
		}()
	}
	const due = `i.status='active' AND (s.requested OR s.lease_until IS NOT NULL)
 AND (s.lease_until IS NULL OR s.lease_until<=now()) AND s.retry_at<=now() AND s.failures<5 AND s.dead_lettered_at IS NULL`
	const take = `UPDATE sync_state s SET requested=false,lease_until=now()+interval '2 minutes',fence=s.fence+1
 FROM plaid_items i WHERE s.item_id=i.id AND `
	const fields = ` RETURNING i.id,i.user_id,i.access_token_encrypted,s.cursor,s.fence`
	var row *sql.Row
	if recovery {
		// Rank only owners with due work. Their latest publication may belong
		// to an idle sibling, so do not filter the lateral history by due.
		// Recheck eligibility on the rows we lock, preserving SKIP LOCKED.
		row = s.DB.QueryRowContext(ctx, `WITH waiting AS MATERIALIZED (
 SELECT DISTINCT i.user_id FROM sync_state s JOIN plaid_items i ON i.id=s.item_id WHERE `+due+`
 ), served AS MATERIALIZED (
 SELECT w.user_id,t.last_served FROM waiting w CROSS JOIN LATERAL (
  SELECT max(h.last_synced_at) AS last_served
  FROM plaid_items p JOIN sync_state h ON h.item_id=p.id WHERE p.user_id=w.user_id
 ) t
 ), candidate AS (
 SELECT s.item_id FROM sync_state s JOIN plaid_items i ON s.item_id=i.id JOIN served t ON t.user_id=i.user_id WHERE `+due+`
 ORDER BY t.last_served NULLS FIRST,s.retry_at,i.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
 ) `+take+`s.item_id=(SELECT item_id FROM candidate)`+fields)
	} else {
		row = s.DB.QueryRowContext(ctx, take+`i.id=$1 AND i.user_id=$2 AND `+due+fields, item, user)
	}
	var encrypted, start string
	var fence int64
	err := row.Scan(&item, &user, &encrypted, &start, &fence)
	if errors.Is(err, sql.ErrNoRows) {
		if recovery {
			idle = true
			return Result{}, nil
		}
		return Result{}, ErrBusy
	}
	if err != nil {
		return Result{}, err
	}
	endClaim()
	return s.publishClaim(ctx, item, user, encrypted, start, fence)
}

func (s *Service) publishClaim(ctx context.Context, item, user, encrypted, start string, fence int64) (Result, error) {
	result, err := s.fetchAndPublish(ctx, item, user, encrypted, start, fence)
	if err != nil {
		reportCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if releaseErr := s.releaseFailed(reportCtx, item, fence, err, errors.Is(ctx.Err(), context.Canceled)); releaseErr != nil {
			return Result{}, errors.Join(err, releaseErr)
		}
	}
	return result, err
}

// Late workers must never modify the new lease. A cancelled worker leaves the
// original checkpoints intact and gives its queued work back without a penalty.
func (s *Service) releaseFailed(ctx context.Context, item string, fence int64, cause error, cancelled bool) error {
	if cancelled || errors.Is(cause, context.Canceled) {
		_, err := s.DB.ExecContext(ctx, `UPDATE sync_state SET lease_until=NULL,requested=true,retry_at=now()
        WHERE item_id=$1 AND fence=$2 AND lease_until IS NOT NULL`, item, fence)
		return err
	}
	var api *APIError
	label := "SYNC_FAILED"
	permanent := false
	var delay time.Duration
	if errors.As(cause, &api) {
		permanent = !api.Retryable
		delay = api.RetryAfter
		if api.Code == "ITEM_LOGIN_REQUIRED" || api.Code == "REAUTH_REQUIRED" {
			label = "REAUTH_REQUIRED"
		}
	}
	if errors.Is(cause, ErrBatchLimit) {
		permanent = true
		label = "BATCH_LIMIT"
	}
	_, err := s.DB.ExecContext(ctx, `UPDATE sync_state SET lease_until=NULL,last_error=$3,failures=failures+1,
       requested=NOT ($4 OR failures>=4),
       dead_lettered_at=CASE WHEN $4 OR failures>=4 THEN now() END,
       retry_at=now()+greatest($5::double precision,15*power(2,least(failures,4))*random())*interval '1 second'
       WHERE item_id=$1 AND fence=$2 AND lease_until IS NOT NULL`, item, fence, label, permanent, delay.Seconds())
	return err
}

func (s *Service) fetchAndPublish(ctx context.Context, item, user, encrypted, start string, fence int64) (published Result, publishErr error) {
	token, err := Decrypt(s.Key, encrypted)
	if err != nil {
		return Result{}, err
	}
	batch, err := s.resumePages(ctx, item, user, encrypted, start, fence)
	if err != nil {
		return Result{}, err
	}
	endProvider := startSpan(ctx, "sync.provider")
	pages, cursor, err := Collect(ctx, batch, token, start, s.Pause)
	endProvider(&err)
	if err != nil {
		return Result{}, err
	}
	defer startSpan(ctx, "sync.publish")(&publishErr)
	// The last page is fetched again on a crash. Publication and checkpoint
	// cleanup share the same transaction. Never hold locks over network I/O.
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return Result{}, err
	}
	defer tx.Rollback()
	var valid bool
	err = tx.QueryRowContext(ctx, `SELECT true FROM plaid_items i JOIN sync_state s ON s.item_id=i.id WHERE i.id=$1 AND i.user_id=$2 AND i.status='active' AND i.access_token_encrypted=$3 AND s.cursor=$4 AND s.fence=$5 AND lease_until>clock_timestamp() FOR UPDATE OF i,s`, item, user, encrypted, start, fence).Scan(&valid)
	if errors.Is(err, sql.ErrNoRows) {
		return Result{}, ErrBusy
	}
	if err != nil {
		return Result{}, err
	}
	if len(pages) > 1 {
		if _, err = tx.ExecContext(ctx, `DELETE FROM sync_checkpoints WHERE item_id=$1`, item); err != nil {
			return Result{}, err
		}
	}
	result := Result{Pages: len(pages)}
	type link struct{ pending, posted string }
	var links []link
	// Keep the single-row path cheap. A prepared statement is scoped to
	// this transaction and reused across pages without reordering writes.
	const upsert = `INSERT INTO transactions(user_id,account_id,item_id,plaid_transaction_id,source,description,amount,currency,date,pending,predicted_category_id)
    SELECT $1,a.id,$2,$3,'plaid',$4,$5,$6,$7,$8,$9 FROM accounts a WHERE a.item_id=$2 AND a.user_id=$1 AND a.plaid_account_id=$10 AND a.currency=$6
    ON CONFLICT(item_id,plaid_transaction_id) DO UPDATE SET account_id=EXCLUDED.account_id,description=EXCLUDED.description,amount=EXCLUDED.amount,currency=EXCLUDED.currency,date=EXCLUDED.date,pending=EXCLUDED.pending,predicted_category_id=EXCLUDED.predicted_category_id,removed_at=NULL,updated_at=now()`
	var prepared *sql.Stmt
	writeChange := func(values ...any) (sql.Result, error) {
		if prepared != nil {
			return prepared.ExecContext(ctx, values...)
		}
		return tx.ExecContext(ctx, upsert, values...)
	}
	for _, page := range pages {
		if prepared == nil && len(page.Added)+len(page.Modified) >= 8 {
			prepared, err = tx.PrepareContext(ctx, upsert)
			if err != nil {
				return Result{}, err
			}
		}
		for _, a := range page.Accounts {
			if a.Balances.Currency != "CAD" && a.Balances.Currency != "USD" {
				return Result{}, errors.New("unsupported account currency")
			}
			var balance any
			if a.Balances.Current != nil {
				balance, err = Amount(string(*a.Balances.Current), false)
				if err != nil {
					return Result{}, err
				}
			}
			if a.ID == "" || a.Name == "" {
				return Result{}, errors.New("invalid account")
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO accounts(user_id,item_id,plaid_account_id,name,mask,type,currency,current_balance) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(item_id,plaid_account_id) DO UPDATE SET name=EXCLUDED.name,mask=EXCLUDED.mask,type=EXCLUDED.type,currency=EXCLUDED.currency,current_balance=EXCLUDED.current_balance`, user, item, a.ID, a.Name, a.Mask, a.Type, a.Balances.Currency, balance)
			if err != nil {
				return Result{}, err
			}
		}
		changes := append(append([]Transaction{}, page.Added...), page.Modified...)
		for _, t := range changes {
			if t.PendingID != "" && !t.Pending && t.PendingID != t.ID {
				links = append(links, link{t.PendingID, t.ID})
			}
			amount, e := Amount(string(t.Amount), true)
			if e != nil {
				return Result{}, e
			}
			if t.ID == "" || t.AccountID == "" || t.Description == "" {
				return Result{}, errors.New("invalid transaction")
			}
			if _, e = time.Parse("2006-01-02", t.Date); e != nil {
				return Result{}, errors.New("invalid date")
			}
			if t.Currency != "CAD" && t.Currency != "USD" {
				return Result{}, errors.New("unsupported currency")
			}
			r, e := writeChange(user, item, t.ID, t.Description, amount, t.Currency, t.Date, t.Pending, Predict(t.Description), t.AccountID)
			if e != nil {
				return Result{}, e
			}
			n, e := r.RowsAffected()
			if e != nil || n != 1 {
				return Result{}, errors.New("transaction account missing or currency mismatch")
			}
		}
		for _, r := range page.Removed {
			if r.ID == "" {
				return Result{}, errors.New("invalid removed transaction")
			}
			_, err = tx.ExecContext(ctx, `UPDATE transactions SET removed_at=now(),updated_at=now() WHERE item_id=$1 AND user_id=$2 AND plaid_transaction_id=$3`, item, user, r.ID)
			if err != nil {
				return Result{}, err
			}
		}
		result.Added += len(page.Added)
		result.Modified += len(page.Modified)
		result.Removed += len(page.Removed)
	}
	// A pending removal and its settlement may arrive on different pages.
	// Resolve explicit provider references after staging the entire batch.
	for _, l := range links {
		_, err = tx.ExecContext(ctx, `UPDATE transactions posted SET canonical_id=old.canonical_id,
 category_override_id=COALESCE(posted.category_override_id,old.category_override_id)
 FROM transactions old WHERE posted.user_id=$1 AND posted.item_id=$2 AND posted.plaid_transaction_id=$3
 AND old.user_id=$1 AND old.item_id=$2 AND old.plaid_transaction_id=$4 AND old.pending
 AND old.account_id=posted.account_id AND old.currency=posted.currency
 AND NOT posted.pending AND posted.removed_at IS NULL AND posted.canonical_id<>old.canonical_id`, user, item, l.posted, l.pending)
		if err != nil {
			return Result{}, err
		}
	}
	_, err = tx.ExecContext(ctx, `UPDATE sync_state SET cursor=$1,last_synced_at=now(),last_error=NULL,lease_until=NULL,failures=0,dead_lettered_at=NULL WHERE item_id=$2`, cursor, item)
	if err != nil {
		return Result{}, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO sync_publications(item_id,fence,pages,added,modified,removed) VALUES($1,$2,$3,$4,$5,$6)`, item, fence, result.Pages, result.Added, result.Modified, result.Removed); err != nil {
		return Result{}, err
	}
	if err = tx.Commit(); err != nil {
		return Result{}, err
	}
	return result, nil
}
