// Package risk computes independently addressable, deterministic path batches.
package risk

import (
	"context"
	"errors"
	"math"
	"sync"
)

type Input struct {
	LostIncome                                        *float64
	Bonus, FXLoss                                     float64
	BonusMonth, Delay                                 int
	Start, Monthly, Annual, Sigma, Crash, Rent, Extra float64
	Due                                               []float64
	At, Gap                                           int
	Seed                                              uint32
}
type Batch struct {
	Input  Input `json:"input"`
	Offset int   `json:"offset"`
	Count  int   `json:"count"`
}
type Result struct {
	Paths         [][2]float64 `json:"paths"`
	BaseReserve   float64      `json:"baseReserve"`
	StressReserve float64      `json:"stressReserve"`
}

func deposits(p Input, stress bool) ([]float64, float64) {
	out := make([]float64, len(p.Due))
	reserve := 0.0
	for i := len(out) - 1; i >= 0; i-- {
		cash := p.Monthly - p.Due[i]
		if stress {
			cash += p.Extra - p.Rent
			if i < p.Gap {
				if p.LostIncome == nil {
					cash -= math.Max(0, p.Monthly)
				} else {
					cash -= *p.LostIncome
				}
			}
		}
		if (!stress && i == p.BonusMonth) || (stress && i == p.BonusMonth+p.Delay) {
			cash += p.Bonus
		}
		out[i] = math.Max(0, cash-reserve)
		reserve = math.Max(0, reserve-cash)
	}
	return out, reserve
}
func Run(ctx context.Context, b Batch, workers int) (Result, error) {
	p := b.Input
	n := len(p.Due)
	if p.Bonus < 0 || p.Bonus > 1e16 || p.FXLoss < 0 || p.FXLoss > 1 || p.BonusMonth < 0 || p.BonusMonth >= n || p.Delay < 0 || p.Delay > 600 || (p.LostIncome != nil && (*p.LostIncome < 0 || *p.LostIncome > 1e16)) || b.Count < 1 || b.Count > 2000 || b.Offset < 0 || b.Offset > 2000-b.Count || workers < 1 || workers > 4 || n < 1 || n > 600 || p.Annual < -.10 || p.Annual > .15 || p.Sigma < 0 || p.Sigma > .6 || p.Crash < 0 || p.Crash > 1 || p.Gap < 0 || p.Gap > n || p.At < 0 || p.At >= n || p.Start < 0 || p.Rent < 0 || p.Extra < 0 {
		return Result{}, errors.New("invalid simulation bounds")
	}
	for _, x := range append([]float64{p.Start, math.Abs(p.Monthly), p.Rent, p.Extra}, p.Due...) {
		if x < 0 || x > 1e16 {
			return Result{}, errors.New("invalid amount")
		}
	}
	base, a := deposits(p, false)
	stress, c := deposits(p, true)
	result := Result{Paths: make([][2]float64, b.Count), BaseReserve: a, StressReserve: c}
	sigma := p.Sigma / math.Sqrt(12)
	drift := math.Log1p(p.Annual)/12 - sigma*sigma/2
	var wg sync.WaitGroup
	for lane := 0; lane < workers; lane++ {
		wg.Add(1)
		go func(start int) {
			defer wg.Done()
			for k := start; k < b.Count; k += workers {
				if ctx.Err() != nil {
					return
				}
				state := p.Seed + uint32(k+b.Offset+1)*0x9e3779b9
				uniform := func() float64 { state = state*1664525 + 1013904223; return (float64(state) + .5) / 4294967296 }
				x, y := p.Start, p.Start
				for i := range p.Due {
					factor := math.Exp(drift + sigma*math.Sqrt(-2*math.Log(uniform()))*math.Cos(2*math.Pi*uniform()))
					x = x*factor + base[i]
					y *= factor
					if i == p.At {
						y *= (1 - p.Crash) * (1 - p.FXLoss)
					}
					y += stress[i]
				}
				result.Paths[k] = [2]float64{x, y}
			}
		}(lane)
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	return result, nil
}
