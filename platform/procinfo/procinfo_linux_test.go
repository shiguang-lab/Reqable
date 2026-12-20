//go:build linux

package procinfo

import "testing"

func TestParseProcNetTCPInodes(t *testing.T) {
	sample := `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:2328 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 12345 1 0000000000000000 100 0 0 10 0
   1: 0100007F:D431 0100007F:2328 01 00000000:00000000 00:00000000 00000000  1000        0 67890 1 0000000000000000 20 4 30 10 -1
`
	inodes := parseProcNetTCPInodes(sample, 0xD431)
	if len(inodes) != 1 || inodes[0] != "67890" {
		t.Fatalf("parseProcNetTCPInodes got %v, want [67890]", inodes)
	}
	if listen := parseProcNetTCPInodes(sample, 0x2328); len(listen) != 0 {
		t.Fatalf("expected listening socket to be skipped, got %v", listen)
	}
}
