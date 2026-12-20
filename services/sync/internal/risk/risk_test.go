package risk

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func example() Batch {
	return Batch{Input: Input{Start: 25000, Monthly: 2500, Annual: .05, Sigma: .17, Crash: .3, At: 340, Seed: 20, Due: make([]float64, 360)}, Count: 2000}
}
func TestRepeatableRecovery(t *testing.T) {
	p := example()
	a, e := Run(context.Background(), p, 1)
	if e != nil {
		t.Fatal(e)
	}
	b, e := Run(context.Background(), p, 4)
	if e != nil || !reflect.DeepEqual(a, b) {
		t.Fatal("concurrency changed paths")
	}
	p.Count = 250
	p.Offset = 1750
	c, e := Run(context.Background(), p, 3)
	if e != nil || !reflect.DeepEqual(a.Paths[1750:], c.Paths) {
		t.Fatal("resume drift")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, e := Run(ctx, p, 1); !errors.Is(e, context.Canceled) {
		t.Fatal("ignored cancellation")
	}
}
func TestDeadline(t *testing.T) {
	b := Batch{Input: Input{Monthly: 10, Due: []float64{0, 20, 0, 0}, Gap: 1}, Count: 1}
	x, e := Run(context.Background(), b, 1)
	if e != nil || x.StressReserve != 10 || x.Paths[0][0] != 20 {
		t.Fatal("cash mismatch")
	}
	b.Count = 2001
	if _, e := Run(context.Background(), b, 1); e == nil {
		t.Fatal("ignored cap")
	}
}
func BenchmarkPaths(b *testing.B) {
	for _, n := range []int{1, 4} {
		b.Run(string(rune('0'+n))+"workers", func(b *testing.B) {
			input := example()
			for i := 0; i < b.N; i++ {
				if _, e := Run(context.Background(), input, n); e != nil {
					b.Fatal(e)
				}
			}
		})
	}
}

func TestIncomeAndFXShock(t *testing.T) {
	lost := 500.0
	p := Input{Start: 1000, Monthly: 100, LostIncome: &lost, Due: []float64{0, 0}, Crash: .2, FXLoss: .1, Bonus: 500, Delay: 1, Gap: 1}
	x, e := Run(context.Background(), Batch{Input: p, Count: 1}, 1)
	if e != nil || x.StressReserve != 400 || x.Paths[0][1] != 1320 {
		t.Fatalf("cash path mismatch %v %v", x, e)
	}
}
