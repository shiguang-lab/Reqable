//go:build darwin && cgo

package procinfo

/*
#include <libproc.h>
#include <sys/proc_info.h>
#include <arpa/inet.h>
#include <stdlib.h>
#include <string.h>

static int askableLookupTCPSocketPID(int targetPort, int selfPID) {
	if (targetPort <= 0 || targetPort > 65535) {
		return 0;
	}

	int pidCap = proc_listallpids(NULL, 0);
	if (pidCap <= 0) {
		pidCap = 1024;
	}
	// Add headroom for processes spawned concurrently.
	pidCap += 256;
	pid_t *pids = (pid_t *)malloc((size_t)pidCap * sizeof(pid_t));
	if (pids == NULL) {
		return 0;
	}

	int pidCount = proc_listallpids(pids, pidCap * (int)sizeof(pid_t));
	if (pidCount <= 0) {
		free(pids);
		return 0;
	}

	int fdCap = 256;
	struct proc_fdinfo *fds = (struct proc_fdinfo *)malloc((size_t)fdCap * sizeof(struct proc_fdinfo));
	if (fds == NULL) {
		free(pids);
		return 0;
	}

	int selfMatched = 0;
	int foundPID = 0;

	for (int i = 0; i < pidCount; i++) {
		pid_t pid = pids[i];
		if (pid <= 0) {
			continue;
		}

		int needed = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, NULL, 0);
		if (needed <= 0) {
			continue;
		}
		int neededCount = needed / (int)sizeof(struct proc_fdinfo);
		if (neededCount > fdCap) {
			int newCap = neededCount + 64;
			struct proc_fdinfo *grown = (struct proc_fdinfo *)realloc(fds, (size_t)newCap * sizeof(struct proc_fdinfo));
			if (grown == NULL) {
				continue;
			}
			fds = grown;
			fdCap = newCap;
		}

		int actualBytes = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, fds, fdCap * (int)sizeof(struct proc_fdinfo));
		if (actualBytes <= 0) {
			continue;
		}
		int fdCount = actualBytes / (int)sizeof(struct proc_fdinfo);

		for (int j = 0; j < fdCount; j++) {
			if (fds[j].proc_fdtype != PROX_FDTYPE_SOCKET) {
				continue;
			}
			struct socket_fdinfo si;
			memset(&si, 0, sizeof(si));
			int siBytes = proc_pidfdinfo(pid, fds[j].proc_fd, PROC_PIDFDSOCKETINFO, &si, (int)sizeof(si));
			if (siBytes != (int)sizeof(si)) {
				continue;
			}
			if (si.psi.soi_kind != SOCKINFO_TCP) {
				continue;
			}
			if (si.psi.soi_family != AF_INET && si.psi.soi_family != AF_INET6) {
				continue;
			}
			int lport = (int)ntohs((uint16_t)si.psi.soi_proto.pri_tcp.tcpsi_ini.insi_lport);
			int fport = (int)ntohs((uint16_t)si.psi.soi_proto.pri_tcp.tcpsi_ini.insi_fport);
			if (lport == targetPort && fport != 0) {
				if ((int)pid == selfPID) {
					selfMatched = 1;
				} else {
					foundPID = (int)pid;
					break;
				}
			}
		}
		if (foundPID != 0) {
			break;
		}
	}

	free(fds);
	free(pids);

	if (foundPID != 0) {
		return foundPID;
	}
	if (selfMatched) {
		return selfPID;
	}
	return 0;
}
*/
import "C"

import (
	"os"
	"strconv"
)

func lookupPortDarwin(port string) Info {
	portNum, err := strconv.Atoi(port)
	if err != nil || portNum <= 0 || portNum > 65535 {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	pid := int(C.askableLookupTCPSocketPID(C.int(portNum), C.int(os.Getpid())))
	if pid <= 0 {
		return Info{AppName: "Local Process", AppID: "local"}
	}
	return enrichDarwinProcessInfo(pid, "Local Process")
}
