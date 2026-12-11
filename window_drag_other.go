//go:build !darwin || !cgo

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func setupNativeWindowDrag(_ *application.App, _ application.Window, _ []byte) {}
