package model

import "testing"

func TestClassifyRecordMediaCategory(t *testing.T) {
	tests := []struct {
		name     string
		respCT   string
		proto    string
		path     string
		bodyText string
		binary   bool
		want     MediaCategory
	}{
		{
			name:     "json content type",
			respCT:   "application/json; charset=utf-8",
			path:     "/api/v1/user",
			bodyText: `{"ok":true}`,
			want:     MediaJSON,
		},
		{
			name:     "json returned as text/plain",
			respCT:   "text/plain",
			path:     "/api/web_logger",
			bodyText: `{"status":0}`,
			want:     MediaJSON,
		},
		{
			name:     "json sniffed when content-type omitted",
			respCT:   "",
			path:     "/api/v1/jssdk/up",
			bodyText: `{"code":200}`,
			want:     MediaJSON,
		},
		{
			name:   "der certificate binary by extension",
			respCT: "",
			path:   "/wwdrg3.der",
			binary: true,
			want:   MediaBinary,
		},
		{
			name:   "redirect or empty body without type stays unknown globe",
			respCT: "",
			path:   "/lookup",
			want:   MediaUnknown,
		},
		{
			name:     "plain text without json",
			respCT:   "text/plain",
			path:     "/robots.txt",
			bodyText: "User-agent: *",
			want:     MediaText,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ClassifyRecordMediaCategory(tc.respCT, tc.proto, tc.path, tc.bodyText, tc.binary)
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}
