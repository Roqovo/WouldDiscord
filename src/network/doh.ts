export type BypassMode = "zapret" | "byedpi" | "custom_proxy" | "direct";
export type DiscordChannel = "auto" | "Discord" | "DiscordPTB" | "DiscordCanary";
export type DohProvider = "cloudflare" | "google" | "quad9" | "off";

export interface NetworkConfig {
    discordChannel: DiscordChannel;
    bypassMode: BypassMode;
    dohProvider: DohProvider;
    byedpi: {
        host: string;
        port: number;
        args: string[];
    };
    zapret: {
        tcpPorts: string;
        udpPorts: string;
        strategyArgs: string[];
    };
    customProxy: {
        url: string;
    };
}

export const DOH_TEMPLATES: Record<Exclude<DohProvider, "off">, string> = {
    cloudflare: "https://cloudflare-dns.com/dns-query{?dns}",
    google: "https://dns.google/dns-query{?dns}",
    quad9: "https://dns.quad9.net/dns-query{?dns}"
};

/**
 * Builds Chromium/Electron CLI flags so Discord resolves DNS via DoH
 * and optionally routes TCP/TLS traffic through a local SOCKS5/HTTP proxy.
 */
export function buildElectronNetworkArgs(config: NetworkConfig): string[] {
    const args: string[] = [];

    if (config.dohProvider !== "off") {
        const template = DOH_TEMPLATES[config.dohProvider];
        args.push("--enable-features=DnsOverHttps");
        args.push(`--dns-over-https-templates=${template}`);
    }

    if (config.bypassMode === "byedpi") {
        args.push(`--proxy-server=socks5://${config.byedpi.host}:${config.byedpi.port}`);
        args.push("--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1");
    } else if (config.bypassMode === "custom_proxy" && config.customProxy.url) {
        args.push(`--proxy-server=${config.customProxy.url}`);
    }

    return args;
}
