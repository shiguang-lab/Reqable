package rules

import (
	"regexp"
	"strings"
)

// MatchURL checks whether targetURL matches pattern using wildcard (*, ?) or regex mode.
func MatchURL(pattern, targetURL string, wildcard bool) bool {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return true
	}
	if wildcard {
		re, err := compileWildcard(pattern, false)
		if err != nil {
			return strings.Contains(targetURL, pattern)
		}
		return re.MatchString(targetURL)
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		return strings.Contains(targetURL, pattern)
	}
	return re.MatchString(targetURL)
}

// MatchURLGroups matches pattern against targetURL and returns wildcard capture groups (for * redirect substitution).
func MatchURLGroups(pattern, targetURL string, wildcard bool) (bool, []string) {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return true, nil
	}
	if wildcard {
		re, err := compileWildcard(pattern, true)
		if err != nil {
			return strings.Contains(targetURL, pattern), nil
		}
		m := re.FindStringSubmatch(targetURL)
		if m == nil {
			return false, nil
		}
		return true, m[1:]
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		return strings.Contains(targetURL, pattern), nil
	}
	m := re.FindStringSubmatch(targetURL)
	if m == nil {
		return false, nil
	}
	return true, m[1:]
}

func compileWildcard(pattern string, capture bool) (*regexp.Regexp, error) {
	var b strings.Builder
	b.WriteByte('^')
	for i := 0; i < len(pattern); i++ {
		c := pattern[i]
		switch c {
		case '*':
			if capture {
				b.WriteString("(.*)")
			} else {
				b.WriteString(".*")
			}
		case '?':
			if capture {
				b.WriteString("(.)")
			} else {
				b.WriteByte('.')
			}
		default:
			b.WriteString(regexp.QuoteMeta(string(c)))
		}
	}
	b.WriteByte('$')
	return regexp.Compile(b.String())
}

// MatchText tests whether text matches pattern under regex & caseSensitive flags.
func MatchText(text, pattern string, isRegex, caseSensitive bool) bool {
	if pattern == "" {
		return true
	}
	if isRegex {
		expr := pattern
		if !caseSensitive {
			expr = "(?i)" + expr
		}
		re, err := regexp.Compile(expr)
		if err != nil {
			return false
		}
		return re.MatchString(text)
	}
	if caseSensitive {
		return strings.Contains(text, pattern)
	}
	return strings.Contains(strings.ToLower(text), strings.ToLower(pattern))
}

// ReplaceText replaces occurrences of pattern in text with replacement.
func ReplaceText(text, pattern, replacement string, isRegex, caseSensitive bool) string {
	if pattern == "" {
		return text
	}
	if isRegex {
		expr := pattern
		if !caseSensitive {
			expr = "(?i)" + expr
		}
		re, err := regexp.Compile(expr)
		if err != nil {
			return text
		}
		return re.ReplaceAllString(text, replacement)
	}
	if caseSensitive {
		return strings.ReplaceAll(text, pattern, replacement)
	}
	re := regexp.MustCompile("(?i)" + regexp.QuoteMeta(pattern))
	return re.ReplaceAllLiteralString(text, replacement)
}
