package service

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const protoParseFileLimit = 8 << 20

var (
	protoImportRe  = regexp.MustCompile(`(?m)\bimport\s+(?:public\s+|weak\s+)?"([^"]+)"\s*;`)
	protoPackageRe = regexp.MustCompile(`(?m)\bpackage\s+([A-Za-z_][\w.]*)\s*;`)
	protoServiceRe = regexp.MustCompile(`\bservice\s+([A-Za-z_]\w*)\s*\{`)
	// rpc Name (stream? Req) returns (stream? Resp);
	protoRPCFullRe = regexp.MustCompile(`\brpc\s+([A-Za-z_]\w*)\s*\(\s*(stream\s+)?[^)]*\)\s*returns\s*\(\s*(stream\s+)?`)
)

// PickFile opens a native file dialog for any file type.
// An empty path means the user cancelled.
func (s *PlatformService) PickFile(directory string) (string, error) {
	return promptOpen(&application.OpenFileDialogOptions{
		Title:                "选择文件",
		Directory:            strings.TrimSpace(directory),
		CanChooseFiles:       true,
		CanChooseDirectories: false,
		ResolvesAliases:      true,
		AllowsOtherFileTypes: true,
	})
}

// PickProtoFile opens a native file dialog limited to .proto files.
// An empty path means the user cancelled.
func (s *PlatformService) PickProtoFile(directory string) (string, error) {
	return promptOpen(&application.OpenFileDialogOptions{
		Title:                "选择文件",
		Directory:            strings.TrimSpace(directory),
		CanChooseFiles:       true,
		CanChooseDirectories: false,
		ResolvesAliases:      true,
		AllowsOtherFileTypes: false,
		Filters: []application.FileFilter{
			{DisplayName: "Proto 文件", Pattern: "*.proto"},
		},
	})
}

// PickDirectory opens a native directory dialog for a Proto import path.
// An empty path means the user cancelled.
func (s *PlatformService) PickDirectory(directory string) (string, error) {
	return promptOpen(&application.OpenFileDialogOptions{
		Title:                "选择导入路径",
		Directory:            strings.TrimSpace(directory),
		CanChooseFiles:       false,
		CanChooseDirectories: true,
		CanCreateDirectories: true,
		ResolvesAliases:      true,
	})
}

func promptOpen(opts *application.OpenFileDialogOptions) (string, error) {
	app := applicationGet()
	if app == nil {
		return "", fmt.Errorf("application not ready")
	}
	path, err := app.Dialog.OpenFileWithOptions(opts).PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(path), nil
}

// ParseLocalProto loads the root .proto and resolves imports against importPaths,
// then the root file's own directory. google/protobuf/* may be missing.
// Any other unresolved import is an error so the UI can show 无法解析Proto文件.
func (s *PlatformService) ParseLocalProto(path string, importPaths []string) ([]GrpcReflectService, error) {
	return parseLocalProto(path, importPaths)
}

func parseLocalProto(path string, importPaths []string) ([]GrpcReflectService, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, fmt.Errorf("未选择 Proto 文件")
	}
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return nil, fmt.Errorf("无法读取 Proto 文件")
	}
	seen := map[string]struct{}{}
	var services []GrpcReflectService
	if err := loadProtoFile(path, importPaths, seen, &services); err != nil {
		return nil, err
	}
	return services, nil
}

func loadProtoFile(path string, importPaths []string, seen map[string]struct{}, out *[]GrpcReflectService) error {
	if len(seen) > 128 {
		return fmt.Errorf("Proto 导入层级过深")
	}
	key, err := canonPath(path)
	if err != nil {
		return fmt.Errorf("无法读取 Proto 文件")
	}
	if _, ok := seen[key]; ok {
		return nil
	}
	seen[key] = struct{}{}

	raw, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("无法读取 Proto 文件")
	}
	if len(raw) > protoParseFileLimit {
		return fmt.Errorf("Proto 文件过大")
	}
	src := stripProtoComments(string(raw))
	search := protoSearchDirs(path, importPaths)
	for _, imp := range protoImportRe.FindAllStringSubmatch(src, -1) {
		rel := strings.TrimSpace(imp[1])
		if rel == "" {
			continue
		}
		resolved := resolveProtoImport(rel, search)
		if resolved == "" {
			if strings.HasPrefix(rel, "google/protobuf/") {
				continue
			}
			return fmt.Errorf("无法解析导入 %s", rel)
		}
		if err := loadProtoFile(resolved, importPaths, seen, out); err != nil {
			return err
		}
	}
	*out = append(*out, protoServices(src)...)
	return nil
}

func protoSearchDirs(file string, importPaths []string) []string {
	dirs := make([]string, 0, len(importPaths)+1)
	seen := map[string]struct{}{}
	add := func(dir string) {
		dir = strings.TrimSpace(dir)
		if dir == "" {
			return
		}
		clean := filepath.Clean(dir)
		if _, ok := seen[clean]; ok {
			return
		}
		seen[clean] = struct{}{}
		dirs = append(dirs, clean)
	}
	for _, p := range importPaths {
		add(p)
	}
	add(filepath.Dir(file))
	return dirs
}

func resolveProtoImport(imp string, dirs []string) string {
	rel := filepath.FromSlash(imp)
	if rel == "" || filepath.IsAbs(rel) {
		return ""
	}
	for _, dir := range dirs {
		cand := filepath.Join(dir, rel)
		info, err := os.Stat(cand)
		if err == nil && !info.IsDir() {
			return cand
		}
	}
	return ""
}

func protoServices(src string) []GrpcReflectService {
	pkg := ""
	if m := protoPackageRe.FindStringSubmatch(src); len(m) == 2 {
		pkg = m[1]
	}
	var services []GrpcReflectService
	rest := src
	for {
		loc := protoServiceRe.FindStringSubmatchIndex(rest)
		if loc == nil {
			break
		}
		name := rest[loc[2]:loc[3]]
		bodyStart := loc[1]
		body, ok := protoBraceBody(rest, bodyStart-1)
		if !ok {
			break
		}
		if pkg != "" {
			name = pkg + "." + name
		}
		var methods []GrpcReflectMethod
		seenMethod := map[string]struct{}{}
		for _, rpc := range protoRPCFullRe.FindAllStringSubmatch(body, -1) {
			mName := rpc[1]
			if _, dup := seenMethod[mName]; dup {
				continue
			}
			seenMethod[mName] = struct{}{}
			methods = append(methods, GrpcReflectMethod{
				Name:            mName,
				ClientStreaming: strings.TrimSpace(rpc[2]) != "",
				ServerStreaming: strings.TrimSpace(rpc[3]) != "",
			})
		}
		if methods == nil {
			methods = []GrpcReflectMethod{}
		}
		services = append(services, GrpcReflectService{Name: name, Methods: methods})
		if !ok {
			rest = rest[loc[1]:]
			continue
		}
		// body excludes the closing brace; skip one past it.
		rest = rest[bodyStart+len(body)+1:]
	}
	return services
}

func protoBraceBody(src string, open int) (string, bool) {
	if open < 0 || open >= len(src) || src[open] != '{' {
		return "", false
	}
	depth := 0
	for i := open; i < len(src); i++ {
		switch src[i] {
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return src[open+1 : i], true
			}
		}
	}
	return "", false
}

func stripProtoComments(src string) string {
	var b strings.Builder
	b.Grow(len(src))
	inStr := false
	escape := false
	inLine := false
	inBlock := false
	for i := 0; i < len(src); i++ {
		c := src[i]
		if inLine {
			if c == '\n' {
				inLine = false
				b.WriteByte(c)
			}
			continue
		}
		if inBlock {
			if c == '*' && i+1 < len(src) && src[i+1] == '/' {
				inBlock = false
				i++
				b.WriteByte(' ')
				continue
			}
			if c == '\n' {
				b.WriteByte('\n')
			}
			continue
		}
		if inStr {
			b.WriteByte(c)
			if escape {
				escape = false
				continue
			}
			if c == '\\' {
				escape = true
				continue
			}
			if c == '"' {
				inStr = false
			}
			continue
		}
		if c == '"' {
			inStr = true
			b.WriteByte(c)
			continue
		}
		if c == '/' && i+1 < len(src) {
			if src[i+1] == '/' {
				inLine = true
				i++
				continue
			}
			if src[i+1] == '*' {
				inBlock = true
				i++
				continue
			}
		}
		b.WriteByte(c)
	}
	return b.String()
}

func canonPath(path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		return resolved, nil
	}
	return abs, nil
}
