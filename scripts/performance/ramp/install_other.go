//go:build !linux

package main

import "context"

func (*api) nativeJob(context.Context, int, job) error { return unsafeGraph }
