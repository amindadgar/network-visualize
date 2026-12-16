# Prints one JSON line about current TCP connections every 1.5 seconds.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Windows keeps per-connection byte counts only after an Administrator switches them on.
$counting = $false
try {
Add-Type -TypeDefinition @'
using System;
using System.Net;
using System.Runtime.InteropServices;
public static class Estats {
    [StructLayout(LayoutKind.Sequential)]
    public struct Row4 { public uint State, LocalAddr, LocalPort, RemoteAddr, RemotePort; }
    [StructLayout(LayoutKind.Sequential)]
    public struct Row6 {
        public uint State;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public byte[] LocalAddr;
        public uint LocalScope, LocalPort;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public byte[] RemoteAddr;
        public uint RemoteScope, RemotePort;
    }
    [DllImport("iphlpapi.dll")] static extern uint SetPerTcpConnectionEStats(ref Row4 row, int type, byte[] rw, uint rwVer, uint rwSize, uint offset);
    [DllImport("iphlpapi.dll")] static extern uint SetPerTcp6ConnectionEStats(ref Row6 row, int type, byte[] rw, uint rwVer, uint rwSize, uint offset);
    [DllImport("iphlpapi.dll")] static extern uint GetPerTcpConnectionEStats(ref Row4 row, int type, byte[] rw, uint rwVer, uint rwSize, byte[] ros, uint rosVer, uint rosSize, byte[] rod, uint rodVer, uint rodSize);
    [DllImport("iphlpapi.dll")] static extern uint GetPerTcp6ConnectionEStats(ref Row6 row, int type, byte[] rw, uint rwVer, uint rwSize, byte[] ros, uint rosVer, uint rosSize, byte[] rod, uint rodVer, uint rodSize);

    const int Data = 1;        // TcpConnectionEstatsData
    const uint Established = 5;
    static uint Port(int p) { return (uint)(ushort)IPAddress.HostToNetworkOrder((short)p); }

    // Returns bytes in, bytes out, packets in, packets out; or null if not allowed.
    public static ulong[] Read(string local, int localPort, string remote, int remotePort) {
        IPAddress l = IPAddress.Parse(local), r = IPAddress.Parse(remote);
        byte[] on = { 1 }, rod = new byte[96];
        uint status;
        if (l.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork) {
            Row4 row = new Row4 { State = Established,
                LocalAddr = BitConverter.ToUInt32(l.GetAddressBytes(), 0), LocalPort = Port(localPort),
                RemoteAddr = BitConverter.ToUInt32(r.GetAddressBytes(), 0), RemotePort = Port(remotePort) };
            if (SetPerTcpConnectionEStats(ref row, Data, on, 0, 1, 0) != 0) return null;
            status = GetPerTcpConnectionEStats(ref row, Data, null, 0, 0, null, 0, 0, rod, 0, (uint)rod.Length);
        } else {
            Row6 row = new Row6 { State = Established,
                LocalAddr = l.GetAddressBytes(), LocalPort = Port(localPort),
                RemoteAddr = r.GetAddressBytes(), RemotePort = Port(remotePort) };
            if (SetPerTcp6ConnectionEStats(ref row, Data, on, 0, 1, 0) != 0) return null;
            status = GetPerTcp6ConnectionEStats(ref row, Data, null, 0, 0, null, 0, 0, rod, 0, (uint)rod.Length);
        }
        if (status != 0) return null;
        return new ulong[] { BitConverter.ToUInt64(rod, 16), BitConverter.ToUInt64(rod, 0),
                             BitConverter.ToUInt64(rod, 40), BitConverter.ToUInt64(rod, 32) };
    }
}
'@
$counting = $true
} catch { [Console]::Error.WriteLine("Sizes unavailable: $($_.Exception.Message)") }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
$vpnPattern = 'VPN|TAP-|TUN|Wintun|WireGuard|PPP|Tailscale|ZeroTier|AnyConnect|Fortinet|PANGP'

function Test-Vpn($alias) {
    $adapter = Get-NetAdapter -Name $alias -IncludeHidden -ErrorAction SilentlyContinue
    # Dial-up style VPNs do not appear in the adapter list at all.
    (-not $adapter) -or ("$alias $($adapter.InterfaceDescription)" -match $vpnPattern)
}

while ($true) {
    try {
        $conns = @(foreach ($c in @(Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue)) {
            $n = $null
            if ($counting -and $admin) {
                try { $n = [Estats]::Read($c.LocalAddress, $c.LocalPort, $c.RemoteAddress, $c.RemotePort) } catch {}
            }
            $row = @{ pid = [int]$c.OwningProcess; local = $c.LocalAddress; lport = [int]$c.LocalPort
                      remote = $c.RemoteAddress; rport = [int]$c.RemotePort; counted = [bool]$n
                      bIn = 0; bOut = 0; pIn = 0; pOut = 0 }
            if ($n) { $row.bIn = $n[0]; $row.bOut = $n[1]; $row.pIn = $n[2]; $row.pOut = $n[3] }
            $row
        })

        $apps = @{}
        foreach ($p in Get-Process) { $apps["$($p.Id)"] = $p.ProcessName }

        $active = (Find-NetRoute -RemoteIPAddress 1.1.1.1 -ErrorAction SilentlyContinue | Select-Object -First 1).InterfaceAlias
        $vpn = [bool]($active -and (Test-Vpn $active))
        $phys = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
            Sort-Object RouteMetric | Where-Object { -not (Test-Vpn $_.InterfaceAlias) } | Select-Object -First 1
        $iface = if ($phys) { $phys.InterfaceAlias } else { $active }

        $wire = $null
        if ($iface) {
            $s = Get-NetAdapterStatistics -Name $iface -ErrorAction SilentlyContinue
            if ($s) {
                $wire = @{ bIn = $s.ReceivedBytes; bOut = $s.SentBytes
                           pIn = $s.ReceivedUnicastPackets + $s.ReceivedMulticastPackets + $s.ReceivedBroadcastPackets
                           pOut = $s.SentUnicastPackets + $s.SentMulticastPackets + $s.SentBroadcastPackets }
            }
        }

        $reading = @{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); admin = [bool]$admin; conns = $conns
                      apps = $apps; vpn = $vpn; iface = $iface; router = $phys.NextHop; wire = $wire }
        $line = ConvertTo-Json -InputObject $reading -Compress -Depth 4
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
        $line = $null
    }
    # If the server has gone away, writing fails and the helper ends with it.
    if ($line) { try { [Console]::Out.WriteLine($line); [Console]::Out.Flush() } catch { exit } }
    Start-Sleep -Milliseconds 1500
}
