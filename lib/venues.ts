import type { AccountConfig, VenueId } from "./types"

export const VENUE_META: Record<
  VenueId,
  {
    id: VenueId
    label: string
    shortLabel: string
    color: string
    makerFeeBps: number
    takerFeeBps: number
    explorerUrl: string
  }
> = {
  "lighter-core": {
    id: "lighter-core",
    label: "Lighter Core",
    shortLabel: "Core",
    color: "#0C8076",
    makerFeeBps: 0,
    takerFeeBps: 0,
    explorerUrl: "https://app.lighter.xyz",
  },
  "lighter-rh": {
    id: "lighter-rh",
    label: "Lighter RH",
    shortLabel: "RH",
    color: "#086057",
    makerFeeBps: 0,
    takerFeeBps: 0,
    explorerUrl: "https://robinhoodchain.lighter.xyz",
  },
  txflow: {
    id: "txflow",
    label: "TxFlow",
    shortLabel: "TxFlow",
    color: "#14B8A6",
    makerFeeBps: 1.0,
    takerFeeBps: 3.5,
    explorerUrl: "https://app.txflow.com",
  },
  arcus: {
    id: "arcus",
    label: "Arcus",
    shortLabel: "Arcus",
    color: "#2DD4BF",
    makerFeeBps: 0.5,
    takerFeeBps: 2.5,
    explorerUrl: "https://arcus.xyz",
  },
  tradexyz: {
    id: "tradexyz",
    label: "Trade[XYZ]",
    shortLabel: "XYZ",
    color: "#10B981",
    makerFeeBps: 1.5,
    takerFeeBps: 4.5,
    explorerUrl: "https://app.trade.xyz",
  },
}

export const shortAddr = (addr: string) =>
  addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr

export const MONITORED_ACCOUNTS: AccountConfig[] = [
  {
    id: "lc-1",
    venue: "lighter-core",
    venueLabel: "Lighter Core",
    address: "0x197A283825E5BDE62BF5B5c704958E7dc889942F",
    shortAddress: shortAddr("0x197A283825E5BDE62BF5B5c704958E7dc889942F"),
    label: "Core · 0x197A…942F",
    color: "#0C8076",
  },
  {
    id: "lc-2",
    venue: "lighter-core",
    venueLabel: "Lighter Core",
    address: "0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4",
    shortAddress: shortAddr("0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4"),
    label: "Core · 0xD4eE…95B4",
    color: "#0A968A",
  },
  {
    id: "rh-1",
    venue: "lighter-rh",
    venueLabel: "Lighter RH",
    address: "0x8823a8c2291920eae9818cbb9443f29fb74bcde1",
    shortAddress: shortAddr("0x8823a8c2291920eae9818cbb9443f29fb74bcde1"),
    label: "RH · 0x8823…cde1",
    color: "#086057",
  },
  {
    id: "rh-2",
    venue: "lighter-rh",
    venueLabel: "Lighter RH",
    address: "0x2a2814c095e40dfd8e67aaf1694644ec4a4e2872",
    shortAddress: shortAddr("0x2a2814c095e40dfd8e67aaf1694644ec4a4e2872"),
    label: "RH · 0x2a28…2872",
    color: "#07433F",
  },
  {
    id: "tf-1",
    venue: "txflow",
    venueLabel: "TxFlow",
    address: "0x197A283825E5BDE62BF5B5c704958E7dc889942F",
    shortAddress: shortAddr("0x197A283825E5BDE62BF5B5c704958E7dc889942F"),
    label: "TxFlow · 0x197A…942F",
    color: "#14B8A6",
  },
  {
    id: "ar-1",
    venue: "arcus",
    venueLabel: "Arcus",
    address: "0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4",
    shortAddress: shortAddr("0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4"),
    label: "Arcus · 0xD4eE…95B4",
    color: "#2DD4BF",
  },
]

export const PINNED_STRATEGIES = [
  { id: "eth-arb", name: "ETH Perp · Core vs RH", query: "ETH" },
  { id: "btc-arb", name: "BTC Cross-Venue", query: "BTC" },
  { id: "spy-rwa", name: "SPY / RWA Spreads", query: "SPY" },
]
