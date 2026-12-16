# Closes one IPv4 TCP connection. Needs Administrator.
param([ipaddress]$Local, [int]$LocalPort, [ipaddress]$Remote, [int]$RemotePort)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Net;
using System.Runtime.InteropServices;
public static class Cutter {
    [StructLayout(LayoutKind.Sequential)]
    public struct Row { public uint State, LocalAddr, LocalPort, RemoteAddr, RemotePort; }
    [DllImport("iphlpapi.dll")] static extern uint SetTcpEntry(ref Row row);
    static uint Port(int p) { return (uint)(ushort)IPAddress.HostToNetworkOrder((short)p); }
    public static uint Cut(IPAddress local, int localPort, IPAddress remote, int remotePort) {
        Row row = new Row { State = 12, // delete this connection
            LocalAddr = BitConverter.ToUInt32(local.GetAddressBytes(), 0), LocalPort = Port(localPort),
            RemoteAddr = BitConverter.ToUInt32(remote.GetAddressBytes(), 0), RemotePort = Port(remotePort) };
        return SetTcpEntry(ref row);
    }
}
'@

$result = [Cutter]::Cut($Local, $LocalPort, $Remote, $RemotePort)
if ($result -ne 0) { [Console]::Error.WriteLine("Windows error $result"); exit 1 }
