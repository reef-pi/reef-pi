package device_manager

import (
	"reflect"
	"testing"

	"github.com/reef-pi/reef-pi/hal"
)

func TestProvisionPlanSkipsPinsWithMoreThanOneRole(t *testing.T) {
	// A PCA9685 offers every channel as both a digital output and a PWM channel.
	pins := []int{0, 1, 2}
	plan := provisionPlan(map[string][]int{
		hal.DigitalOutput.String(): pins,
		hal.PWM.String():           pins,
	}, nil)
	if len(plan) != 0 {
		t.Fatalf("expected no auto-created connectors for dual-role pins, got %v", plan)
	}
}

func TestProvisionPlanKeepsSingleRolePins(t *testing.T) {
	plan := provisionPlan(map[string][]int{
		hal.DigitalOutput.String(): {2, 3},
		hal.DigitalInput.String():  {4},
		hal.PWM.String():           {0, 3},
		hal.AnalogInput.String():   {7},
	}, nil)
	want := map[hal.Capability][]int{
		hal.DigitalOutput: {2},
		hal.DigitalInput:  {4},
		hal.PWM:           {0},
		hal.AnalogInput:   {7},
	}
	if !reflect.DeepEqual(plan, want) {
		t.Fatalf("got %v, want %v", plan, want)
	}
}

func TestProvisionPlanSkipsPinsAlreadyInUse(t *testing.T) {
	plan := provisionPlan(map[string][]int{
		hal.DigitalOutput.String(): {1, 2, 3},
	}, map[int]bool{2: true})
	want := map[hal.Capability][]int{hal.DigitalOutput: {1, 3}}
	if !reflect.DeepEqual(plan, want) {
		t.Fatalf("got %v, want %v", plan, want)
	}
}
