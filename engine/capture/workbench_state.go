package capture

import (
	"sort"
	"strings"

	"github.com/askable/askable/engine/model"
)

type wbDomainEntry struct {
	node         model.DomainNode
	root         *pathTrieNode
	flatChildren []model.DomainPathNode
	flatDirty    bool
}

type wbState struct {
	inited          bool
	contentVer      int64
	totalCount      int
	favoriteCount   int
	deviceCounts    map[string]*model.DeviceNode
	appCounts       map[string]*model.AppNode
	domains         map[string]*wbDomainEntry
	deviceAppCounts map[string]map[string]int
	appHostCounts   map[string]map[string]int
}

func (w *wbState) reset() {
	w.inited = false
	w.totalCount = 0
	w.favoriteCount = 0
	w.deviceCounts = nil
	w.appCounts = nil
	w.domains = nil
	w.deviceAppCounts = nil
	w.appHostCounts = nil
	w.contentVer++
}

func (w *wbState) ensureMaps() {
	if w.deviceCounts == nil {
		w.deviceCounts = make(map[string]*model.DeviceNode)
		w.appCounts = make(map[string]*model.AppNode)
		w.domains = make(map[string]*wbDomainEntry)
		w.deviceAppCounts = make(map[string]map[string]int)
		w.appHostCounts = make(map[string]map[string]int)
	}
}

func (w *wbState) buildFrom(records []*model.TrafficRecord) {
	w.deviceCounts = make(map[string]*model.DeviceNode)
	w.appCounts = make(map[string]*model.AppNode)
	w.domains = make(map[string]*wbDomainEntry)
	w.deviceAppCounts = make(map[string]map[string]int)
	w.appHostCounts = make(map[string]map[string]int)
	w.totalCount = 0
	w.favoriteCount = 0
	w.inited = true
	for _, rec := range records {
		w.addRecordLocked(rec)
	}
	w.contentVer++
}

func workbenchKeys(rec *model.TrafficRecord) (deviceKey, appKey, appName string) {
	deviceKey = rec.DeviceLabel()
	appKey = rec.AppID
	if appKey == "" {
		appKey = rec.AppName
	}
	if appKey == "" {
		appKey = "unknown"
	}
	appName = rec.AppName
	if appName == "" {
		appName = "Unknown"
	}
	return deviceKey, appKey, appName
}

func workbenchRelevantEqual(a, b *model.TrafficRecord) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Favorited == b.Favorited &&
		a.Host == b.Host &&
		a.Path == b.Path &&
		a.Scheme == b.Scheme &&
		a.MediaCategory == b.MediaCategory &&
		a.AppID == b.AppID &&
		a.AppName == b.AppName &&
		a.AppIcon == b.AppIcon &&
		a.DeviceLabel() == b.DeviceLabel()
}

func (w *wbState) addRecord(rec *model.TrafficRecord) {
	if !w.inited || rec == nil {
		return
	}
	w.addRecordLocked(rec)
	w.contentVer++
}

func (w *wbState) addRecordLocked(rec *model.TrafficRecord) {
	if rec == nil {
		return
	}
	w.ensureMaps()
	w.totalCount++
	if rec.Favorited {
		w.favoriteCount++
	}

	deviceKey, appKey, appName := workbenchKeys(rec)
	if node, ok := w.deviceCounts[deviceKey]; ok {
		node.Count++
	} else {
		w.deviceCounts[deviceKey] = &model.DeviceNode{
			ID:    deviceKey,
			Name:  deviceKey,
			Count: 1,
		}
	}

	if node, ok := w.appCounts[appKey]; ok {
		node.Count++
		if node.AppIcon == "" && rec.AppIcon != "" {
			node.AppIcon = rec.AppIcon
		}
	} else {
		w.appCounts[appKey] = &model.AppNode{
			AppID:   appKey,
			AppName: appName,
			AppIcon: rec.AppIcon,
			Count:   1,
		}
	}

	incRefMap(w.deviceAppCounts, deviceKey, appKey)
	if appName != "" && appName != appKey {
		incRefMap(w.deviceAppCounts, deviceKey, appName)
	}

	host := rec.Host
	if host != "" {
		ent, ok := w.domains[host]
		if !ok {
			ent = &wbDomainEntry{
				node: model.DomainNode{
					Host:   host,
					Scheme: rec.Scheme,
					Count:  1,
				},
				root: &pathTrieNode{
					children: make(map[string]*pathTrieNode),
				},
				flatDirty: true,
			}
			w.domains[host] = ent
		} else {
			ent.node.Count++
			ent.flatDirty = true
		}
		insertPathIntoTrie(ent.root, rec.Path, rec.MediaCategory)

		incRefMap(w.appHostCounts, appKey, host)
		if appName != "" && appName != appKey {
			incRefMap(w.appHostCounts, appName, host)
		}
	}
}

func (w *wbState) removeRecord(rec *model.TrafficRecord) {
	if !w.inited || rec == nil {
		return
	}
	w.totalCount--
	if w.totalCount < 0 {
		w.totalCount = 0
	}
	if rec.Favorited && w.favoriteCount > 0 {
		w.favoriteCount--
	}

	deviceKey, appKey, appName := workbenchKeys(rec)
	if node, ok := w.deviceCounts[deviceKey]; ok {
		node.Count--
		if node.Count <= 0 {
			delete(w.deviceCounts, deviceKey)
		}
	}
	if node, ok := w.appCounts[appKey]; ok {
		node.Count--
		if node.Count <= 0 {
			delete(w.appCounts, appKey)
		}
	}

	decRefMap(w.deviceAppCounts, deviceKey, appKey)
	if appName != "" && appName != appKey {
		decRefMap(w.deviceAppCounts, deviceKey, appName)
	}

	host := rec.Host
	if host != "" {
		if ent, ok := w.domains[host]; ok {
			ent.node.Count--
			if ent.node.Count <= 0 {
				delete(w.domains, host)
			} else {
				removePathFromTrie(ent.root, rec.Path)
				ent.flatDirty = true
			}
		}
		decRefMap(w.appHostCounts, appKey, host)
		if appName != "" && appName != appKey {
			decRefMap(w.appHostCounts, appName, host)
		}
	}
	w.contentVer++
}

func (w *wbState) snapshot(totalCount int) model.WorkbenchSnapshot {
	devices := make([]model.DeviceNode, 0, len(w.deviceCounts))
	for _, d := range w.deviceCounts {
		devices = append(devices, *d)
	}
	sort.Slice(devices, func(i, j int) bool {
		if devices[i].ID == "本机" {
			return true
		}
		if devices[j].ID == "本机" {
			return false
		}
		return strings.ToLower(devices[i].Name) < strings.ToLower(devices[j].Name)
	})

	apps := make([]model.AppNode, 0, len(w.appCounts))
	for _, a := range w.appCounts {
		apps = append(apps, *a)
	}
	sort.Slice(apps, func(i, j int) bool {
		if apps[i].Count != apps[j].Count {
			return apps[i].Count > apps[j].Count
		}
		return strings.ToLower(apps[i].AppName) < strings.ToLower(apps[j].AppName)
	})

	domains := make([]model.DomainNode, 0, len(w.domains))
	for host, ent := range w.domains {
		if ent.flatDirty {
			if ent.root != nil && len(ent.root.children) > 0 {
				ent.flatChildren = flattenPathTrie(host, ent.root)
			} else {
				ent.flatChildren = nil
			}
			ent.flatDirty = false
		}
		dn := ent.node
		dn.Children = ent.flatChildren
		domains = append(domains, dn)
	}
	sort.Slice(domains, func(i, j int) bool {
		return strings.ToLower(domains[i].Host) < strings.ToLower(domains[j].Host)
	})

	deviceApps := make(map[string][]string, len(w.deviceAppCounts))
	for device, set := range w.deviceAppCounts {
		list := make([]string, 0, len(set))
		for app := range set {
			list = append(list, app)
		}
		sort.Strings(list)
		deviceApps[device] = list
	}
	appHosts := make(map[string][]string, len(w.appHostCounts))
	for app, set := range w.appHostCounts {
		list := make([]string, 0, len(set))
		for host := range set {
			list = append(list, host)
		}
		sort.Strings(list)
		appHosts[app] = list
	}

	return model.WorkbenchSnapshot{
		Bookmarks:     nil,
		Devices:       devices,
		Applications:  apps,
		Domains:       domains,
		DeviceApps:    deviceApps,
		AppHosts:      appHosts,
		TotalCount:    totalCount,
		FilteredCount: 0,
		FavoriteCount: w.favoriteCount,
	}
}

func incRefMap(outer map[string]map[string]int, k1, k2 string) {
	inner, ok := outer[k1]
	if !ok {
		inner = make(map[string]int)
		outer[k1] = inner
	}
	inner[k2]++
}

func decRefMap(outer map[string]map[string]int, k1, k2 string) {
	inner, ok := outer[k1]
	if !ok {
		return
	}
	inner[k2]--
	if inner[k2] <= 0 {
		delete(inner, k2)
		if len(inner) == 0 {
			delete(outer, k1)
		}
	}
}

func removePathFromTrie(root *pathTrieNode, rawPath string) {
	if root == nil {
		return
	}
	trimmed := strings.Trim(rawPath, "/")
	if trimmed == "" {
		return
	}
	parts := strings.Split(trimmed, "/")
	cur := root
	const maxTreeDepth = 10
	type pathStep struct {
		parent *pathTrieNode
		part   string
		child  *pathTrieNode
	}
	var trail [maxTreeDepth]pathStep
	depth := 0
	for i, part := range parts {
		if part == "" {
			continue
		}
		if i >= maxTreeDepth-1 && i < len(parts)-1 {
			part = strings.Join(parts[i:], "/")
		}
		child, ok := cur.children[part]
		if !ok {
			return
		}
		trail[depth] = pathStep{parent: cur, part: part, child: child}
		depth++
		cur = child
		if i >= maxTreeDepth-1 || depth >= maxTreeDepth {
			break
		}
	}
	if depth > 0 {
		leaf := trail[depth-1].child
		if leaf.leafCount > 0 {
			leaf.leafCount--
		}
		leaf.isLeaf = leaf.leafCount > 0
	}
	for i := depth - 1; i >= 0; i-- {
		step := trail[i]
		step.child.count--
		if step.child.count <= 0 {
			delete(step.parent.children, step.part)
		}
	}
}
