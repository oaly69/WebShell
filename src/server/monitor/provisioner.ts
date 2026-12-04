import { SshClient, normalizeHostAddress } from '../ssh/client';
import { MONITOR_SHELL_COMMAND, MetricsParser } from '../ssh/monitor';
import type { MonitorMetricsSnapshot } from '@shared/types';

export interface SshExecTarget {
  hostname: string;
  port: number;
  username: string;
  auth_type: 'password' | 'private_key';
  password?: string;
  privateKey?: string;
  passphrase?: string;
  connectionMode?: 'tcp' | 'cf_tunnel';
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
  host_key?: string | null;
}

export async function runOneShotSshExec(
  target: SshExecTarget,
  command: string,
  timeoutMs = 35_000
): Promise<{ output: string }> {
  const { port: cleanPort } = normalizeHostAddress(target.hostname, target.port);
  const chunks: Uint8Array[] = [];
  let hostKeyErrorMsg = '';
  let ssh: SshClient | null = null;

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ssh?.close('One-shot exec finished');
      } catch {}
      if (err) {
        reject(err);
      } else {
        const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.length;
        }
        resolve({ output: new TextDecoder().decode(merged) });
      }
    };

    const timer = setTimeout(() => {
      finish(new Error('SSH 执行超时，请检查目标主机网络或安装脚本下载速度'));
    }, timeoutMs);

    ssh = new SshClient({
      hostname: target.hostname,
      port: cleanPort,
      username: target.username,
      authType: target.auth_type,
      password: target.password,
      privateKey: target.privateKey,
      passphrase: target.passphrase,
      connectionMode: target.connectionMode,
      cfAccessClientId: target.cfAccessClientId,
      cfAccessClientSecret: target.cfAccessClientSecret,
      cols: 120,
      rows: 24,
      keepaliveInterval: 0,
      expectedHostKey: target.host_key || undefined,
      onHostKeyProblem: (err) => {
        hostKeyErrorMsg =
          err.kind === 'mismatch'
            ? `主机指纹变更 (${err.fingerprint})，已中止连接`
            : `主机指纹未信任 (${err.fingerprint})，请先连接一次终端确认指纹`;
      },
      onShellData: () => {},
      onExecData: (data) => {
        chunks.push(data);
      },
      onExecClose: () => {
        finish();
      },
      onClose: (reason) => {
        if (!settled) {
          finish(new Error(hostKeyErrorMsg || reason || 'SSH 连接已关闭'));
        }
      },
    });

    ssh
      .connect()
      .then(() => {
        if (settled || !ssh) return;
        return ssh.openChannel('exec', command);
      })
      .catch((err: any) => {
        finish(new Error(hostKeyErrorMsg || err?.message || 'SSH 连接失败'));
      });
  });
}

function shellEscapeArg(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

export function buildInstallAgentCommand(opts: {
  nodeId: string;
  secret: string;
  reportUrl: string;
  ghProxy?: string;
  interval?: number;
  pingCt?: string;
  pingCu?: string;
  pingCm?: string;
  pingBd?: string;
  pingMode?: 'tcp' | 'icmp';
}): string {
  const args = [
    'install',
    `-id=${opts.nodeId}`,
    `-secret=${opts.secret}`,
    `-url=${opts.reportUrl}`,
    `-interval=${opts.interval || 10}`,
  ];
  if (opts.ghProxy?.trim()) {
    args.push(`--install-ghproxy=${opts.ghProxy.trim().replace(/\/+$/, '')}`);
  }
  if (opts.pingCt?.trim()) args.push(`-ct=${opts.pingCt.trim()}`);
  if (opts.pingCu?.trim()) args.push(`-cu=${opts.pingCu.trim()}`);
  if (opts.pingCm?.trim()) args.push(`-cm=${opts.pingCm.trim()}`);
  if (opts.pingBd?.trim()) args.push(`-bgp=${opts.pingBd.trim()}`);
  if (opts.pingMode) args.push(`-ping_mode=${opts.pingMode}`);

  const baseScriptUrl = 'https://raw.githubusercontent.com/huilang-me/cfsm-agent/main/install.sh';
  const scriptUrl = opts.ghProxy?.trim()
    ? `${opts.ghProxy.trim().replace(/\/+$/, '')}/${baseScriptUrl}`
    : baseScriptUrl;

  const escapedArgs = args.map(shellEscapeArg).join(' ');
  return `sh -c 'if command -v curl >/dev/null 2>&1; then curl -fsSL ${shellEscapeArg(scriptUrl)} | sh -s -- ${escapedArgs}; elif command -v wget >/dev/null 2>&1; then wget -qO- ${shellEscapeArg(scriptUrl)} | sh -s -- ${escapedArgs}; else echo "ERROR: curl or wget not found" >&2; exit 1; fi' 2>&1`;
}

export function buildUninstallAgentCommand(): string {
  const scriptUrl = 'https://raw.githubusercontent.com/huilang-me/cfsm-agent/main/install.sh';
  return `sh -c 'if command -v curl >/dev/null 2>&1; then curl -fsSL ${shellEscapeArg(scriptUrl)} | sh -s -- uninstall; elif command -v wget >/dev/null 2>&1; then wget -qO- ${shellEscapeArg(scriptUrl)} | sh -s -- uninstall; fi; systemctl stop cf-probe 2>/dev/null || true; systemctl disable cf-probe 2>/dev/null || true' 2>&1`;
}

// Single-shot (2 iterations, 1s apart) version of MONITOR_SHELL_COMMAND for Mode B agentless probing
const ONE_SHOT_PROBE_CMD = MONITOR_SHELL_COMMAND.replace(
  'while true; do',
  'for _i in 1 2; do'
).replace('sleep 2', '[ "$_i" = "1" ] && sleep 1');

export async function probeHostViaSsh(target: SshExecTarget): Promise<{
  snap: MonitorMetricsSnapshot;
  meta: {
    os?: string;
    arch?: string;
    kernel_version?: string;
    cpu_info?: string;
    cpu_cores?: number;
    ram_total?: number;
    swap_total?: number;
    disk_total?: number;
  };
}> {
  const { output } = await runOneShotSshExec(target, ONE_SHOT_PROBE_CMD, 20_000);
  const parser = new MetricsParser();
  const blocks = output.split('---FS_METRIC_END---');
  let latest = null;

  for (const raw of blocks) {
    const startIdx = raw.indexOf('---FS_METRIC_START---');
    if (startIdx === -1) continue;
    const blockBody = raw.slice(startIdx + '---FS_METRIC_START---'.length);
    const parsed = parser.parseBlock(blockBody);
    if (parsed) latest = parsed;
  }

  if (!latest) {
    throw new Error('未能解析到有效的系统监控输出');
  }

  const rootDisk = latest.disks.find((d) => d.mount === '/') || latest.disks[0];
  const snap: MonitorMetricsSnapshot = {
    timestamp: Date.now(),
    cpu: Number(latest.cpu.percent.toFixed(1)),
    load_avg: latest.cpu.loadAvg.map((n) => n.toFixed(2)).join(', '),
    ram_total: latest.mem.total,
    ram_used: latest.mem.used,
    swap_total: latest.swap.total,
    swap_used: latest.swap.used,
    disk_total: rootDisk?.size ?? 0,
    disk_used: rootDisk?.used ?? 0,
    net_in_speed: latest.net.rxSpeed,
    net_out_speed: latest.net.txSpeed,
    net_rx: 0,
    net_tx: 0,
    net_rx_monthly: 0,
    net_tx_monthly: 0,
    processes: latest.procs.length,
    tcp_conn: 0,
    udp_conn: 0,
  };

  return {
    snap,
    meta: {
      os: latest.sys?.os,
      arch: latest.sys?.arch,
      kernel_version: latest.sys?.kernel,
      cpu_info: latest.sys?.cpuModel,
      cpu_cores: latest.sys?.cpuCores || latest.cpu.cores,
      ram_total: snap.ram_total,
      swap_total: snap.swap_total,
      disk_total: snap.disk_total,
    },
  };
}
