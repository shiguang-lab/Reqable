package service

import (
	"net"
	"net/http"
	"testing"

	"golang.org/x/net/http2"
)

func TestParseGrpcTargetUsesExplicitPort(t *testing.T) {
	got, err := parseGrpcTarget("https://api.example.com:50051/pkg.Svc/Method")
	if err != nil {
		t.Fatal(err)
	}
	if got.addr != "api.example.com:50051" || !got.useTLS {
		t.Fatalf("target = %#v", got)
	}
	plain, err := parseGrpcTarget("grpc://127.0.0.1:50051")
	if err != nil {
		t.Fatal(err)
	}
	if plain.addr != "127.0.0.1:50051" || plain.useTLS {
		t.Fatalf("plain = %#v", plain)
	}
	if _, err := parseGrpcTarget("  "); err == nil {
		t.Fatal("expected empty url error")
	}
}

func TestReflectGrpcListsServicesAndSkipsReflection(t *testing.T) {
	ln := startReflectServer(t, map[string]http.HandlerFunc{
		grpcReflectV1:      reflectHandler(t, false),
		grpcReflectV1Alpha: reflectHandler(t, false),
	})
	defer ln.Close()

	svc := NewRestService(nil, nil, nil, nil)
	out := svc.ReflectGrpc(GrpcReflectInput{URL: "grpc://" + ln.Addr().String()})
	if !out.OK {
		t.Fatalf("reflect failed: %s", out.Error)
	}
	if len(out.Services) != 1 || out.Services[0].Name != "helloworld.Greeter" {
		t.Fatalf("services = %#v", out.Services)
	}
	if !containsMethod(out.Services[0].Methods, "SayHello") || !containsMethod(out.Services[0].Methods, "Watch") {
		t.Fatalf("methods = %#v", out.Services[0].Methods)
	}
}

func TestReflectGrpcFallsBackToV1Alpha(t *testing.T) {
	ln := startReflectServer(t, map[string]http.HandlerFunc{
		grpcReflectV1: func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/grpc")
			w.Header().Set("grpc-status", "12")
			w.Header().Set("grpc-message", "unimplemented")
			w.WriteHeader(http.StatusOK)
		},
		grpcReflectV1Alpha: reflectHandler(t, false),
	})
	defer ln.Close()

	svc := NewRestService(nil, nil, nil, nil)
	out := svc.ReflectGrpc(GrpcReflectInput{URL: "http://" + ln.Addr().String()})
	if !out.OK || len(out.Services) != 1 || out.Services[0].Name != "helloworld.Greeter" {
		t.Fatalf("fallback result = %#v", out)
	}
}

func TestReflectGrpcEmptyURL(t *testing.T) {
	svc := NewRestService(nil, nil, nil, nil)
	out := svc.ReflectGrpc(GrpcReflectInput{})
	if out.OK || out.Error == "" {
		t.Fatalf("expected failure, got %#v", out)
	}
}

func containsMethod(list []GrpcReflectMethod, want string) bool {
	for _, m := range list {
		if m.Name == want {
			return true
		}
	}
	return false
}

func startReflectServer(t *testing.T, routes map[string]http.HandlerFunc) net.Listener {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	h2s := &http2.Server{}
	mux := http.NewServeMux()
	for path, h := range routes {
		mux.HandleFunc(path, h)
	}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go h2s.ServeConn(conn, &http2.ServeConnOpts{Handler: mux})
		}
	}()
	return ln
}

func reflectHandler(t *testing.T, failList bool) http.HandlerFunc {
	t.Helper()
	fd := encodeBytesField(2, []byte("helloworld"))
	methodHello := encodeStringField(1, "SayHello")
	methodWatch := encodeStringField(1, "Watch")
	svc := append(encodeStringField(1, "Greeter"), encodeBytesField(2, methodHello)...)
	svc = append(svc, encodeBytesField(2, methodWatch)...)
	fd = append(fd, encodeBytesField(6, svc)...)

	greeter := encodeBytesField(1, encodeStringField(1, "helloworld.Greeter"))
	reflection := encodeBytesField(1, encodeStringField(1, "grpc.reflection.v1.ServerReflection"))
	list := encodeBytesField(6, append(greeter, reflection...))
	fileResp := encodeBytesField(4, encodeBytesField(1, fd))

	return func(w http.ResponseWriter, r *http.Request) {
		if failList {
			w.Header().Set("Content-Type", "application/grpc")
			w.Header().Set("grpc-status", "12")
			w.WriteHeader(http.StatusOK)
			return
		}
		w.Header().Set("Content-Type", "application/grpc")
		w.WriteHeader(http.StatusOK)
		flusher, _ := w.(http.Flusher)
		for {
			frame, err := readGRPCFrame(r.Body)
			if err != nil {
				return
			}
			var reply []byte
			_ = walkProto(frame, func(num int, wt byte, val []byte) error {
				if num == 7 && wt == 2 {
					reply = list
				}
				if num == 4 && wt == 2 {
					reply = fileResp
				}
				return nil
			})
			if reply == nil {
				return
			}
			if err := writeGRPCFrame(w, reply); err != nil {
				return
			}
			if flusher != nil {
				flusher.Flush()
			}
		}
	}
}
