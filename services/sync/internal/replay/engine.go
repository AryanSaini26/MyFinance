// Package replay explains changes to a saved monthly gross spending decision.
package replay

import (
	"errors"
	"strings"
)

const maxSafe int64 = 1<<53 - 1

var tooLarge = errors.New("comparison too large")

type Fact struct {
	Canonical, Account, Pair, Date, Currency, Category string
	Pending, Removed                                   bool
	Cents                                              int64
}
type Event struct {
	Revision      int64
	Row           string
	Before, After *Fact
}
type Report struct {
	ID, Month, Currency, Category, Policy string
	From, Limit, Spent                    int64
}
type Change struct {
	Revision      int64
	Row           string
	Before, After *Fact
	Delta         int64
	Reason        string
}
type Group struct {
	Delta     int64
	Necessary bool
	Changes   []Change
}
type Comparison struct {
	Report
	To, Revised, FirstFlip int64
	Groups                 []Group
}

func (r Report) value(f *Fact) int64 {
	if f == nil || f.Removed || f.Pending || f.Pair != "" || f.Category == "transfer" ||
		f.Currency != r.Currency || !strings.HasPrefix(f.Date, r.Month+"-") ||
		(r.Category != "" && r.Category != f.Category) || f.Cents >= 0 {
		return 0
	}
	return -f.Cents
}
func reason(a, b *Fact) string {
	switch {
	case b == nil || b.Removed:
		return "Removed"
	case a == nil:
		return "Added"
	case a.Removed:
		return "Restored"
	case a.Pending != b.Pending:
		if b.Pending {
			return "Pending"
		}
		return "Posted"
	case a.Pair != b.Pair:
		if b.Pair != "" {
			return "Transfer linked"
		}
		return "Transfer unlinked"
	case a.Date != b.Date:
		return "Date corrected"
	case a.Category != b.Category:
		return "Recategorized"
	case a.Currency != b.Currency:
		return "Currency corrected"
	case a.Cents != b.Cents:
		return "Amount corrected"
	default:
		return "Identity updated"
	}
}

// Union through both endpoints, even for a pending predecessor contributing zero.
// Deterministic output order is the first appearance in (revision,row) order.
type links map[string]string

func (l links) root(k string) string {
	if l[k] == "" {
		l[k] = k
	}
	for k != l[k] {
		l[k] = l[l[k]]
		k = l[k]
	}
	return k
}
func (l links) join(row string, f *Fact) {
	if f == nil {
		return
	}
	for _, key := range []string{"c" + f.Canonical, "p" + f.Pair} {
		if len(key) > 1 {
			l[l.root(key)] = l.root(row)
		}
	}
}
func Evaluate(r Report, to int64, events []Event) (Comparison, error) {
	out := Comparison{Report: r, To: to, Revised: r.Spent, Groups: []Group{}}
	if r.Limit <= 0 || r.Limit > maxSafe || r.Spent < 0 || r.Spent > maxSafe || to < r.From || to > maxSafe {
		return Comparison{}, tooLarge
	}
	l := links{}
	for _, e := range events {
		l.join("r"+e.Row, e.Before)
		l.join("r"+e.Row, e.After)
	}
	indices := map[string]int{}
	active := map[int]bool{}
	changed := func(total int64) bool { return (r.Spent > r.Limit) != (total > r.Limit) }
	// Bound the sum of absolute changes so any subset remains exact in JS.
	room := maxSafe - r.Spent
	for i, e := range events {
		if e.Revision <= r.From || e.Revision > to || (i > 0 && e.Revision < events[i-1].Revision) {
			return Comparison{}, errors.New("invalid revision order")
		}
		a, b := r.value(e.Before), r.value(e.After)
		if a < 0 || b < 0 || a > maxSafe || b > maxSafe {
			return Comparison{}, tooLarge
		}
		delta := b - a
		if delta < 0 {
			room += delta
		} else {
			room -= delta
		}
		if room < 0 {
			return Comparison{}, tooLarge
		}
		key := l.root("r" + e.Row)
		j, ok := indices[key]
		if !ok {
			j = len(out.Groups)
			indices[key] = j
			out.Groups = append(out.Groups, Group{})
		}
		g := &out.Groups[j]
		if a != 0 || b != 0 {
			active[j] = true
		}
		g.Changes = append(g.Changes, Change{e.Revision, e.Row, e.Before, e.After, delta, reason(e.Before, e.After)})
		g.Delta += delta
		out.Revised += delta
		// No intermediate state of a multi-row commit was observable.
		if i+1 == len(events) || events[i+1].Revision != e.Revision {
			if out.Revised < 0 {
				return Comparison{}, errors.New("inconsistent history")
			}
			if out.FirstFlip == 0 && changed(out.Revised) {
				out.FirstFlip = e.Revision
			}
		}
	}
	visible := out.Groups[:0]
	for i, g := range out.Groups {
		if !active[i] {
			continue
		}
		g.Necessary = changed(out.Revised) && !changed(out.Revised-g.Delta)
		visible = append(visible, g)
	}
	out.Groups = visible
	return out, nil
}
