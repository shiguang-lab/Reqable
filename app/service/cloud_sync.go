package service

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
)

type syncAction int

const (
	syncNone syncAction = iota
	syncUpload
	syncDownload
	syncConflict
)

// decideSync compares the local document with the last successful sync and the cloud copy.
func decideSync(localHash, lastHash, serverHash string, lastRev, serverRev int64, serverExists, localEmpty bool) syncAction {
	if !serverExists {
		if localEmpty && lastRev == 0 {
			return syncNone
		}
		return syncUpload
	}
	if localHash == serverHash {
		return syncNone
	}
	localChanged := lastHash == "" || localHash != lastHash
	if lastHash == "" && localEmpty {
		localChanged = false
	}
	serverChanged := serverRev != lastRev
	switch {
	case localChanged && serverChanged:
		return syncConflict
	case localChanged:
		return syncUpload
	case serverChanged || lastRev == 0:
		return syncDownload
	default:
		return syncConflict
	}
}

func hashJSON(raw json.RawMessage) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func marshalSync(v any) (json.RawMessage, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return raw, nil
}
