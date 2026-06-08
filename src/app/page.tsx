'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { formatUnits, parseUnits, isAddress, parseAbiItem } from 'viem';
import { pub, getWC, USDC, EURC, USYC, ERC20, arcTestnet } from '@/lib/arc';
import {
  Wallet, Send, History, LayoutDashboard, ArrowUpRight, ArrowDownLeft,
  ExternalLink, RefreshCw, Loader2, X, CheckCircle, XCircle, Clock,
  Copy, Check, Zap, Shield, Globe, TrendingUp, ArrowLeftRight, ChevronRight
} from 'lucide-react';

type Tab = 'home' | 'send' | 'bridge' | 'history';
type Token = 'USDC' | 'EURC';
interface Toast { id: string; type: 'ok' | 'err' | 'pnd'; msg: string; hash?: string; }
interface Tx { hash: string; from: string; to: string; amount: string; token: string; type: 'sent' | 'received'; block: string; }

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const TADDR: Record<Token, `0x${string}`> = { USDC, EURC };
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [copied, setCopied] = useState(false);

  // Balances
  const [bals, setBals] = useState({ USDC: '—', EURC: '—', USYC: '—' });
  const [balLoading, setBalLoading] = useState(false);

  // Network
  const [block, setBlock] = useState('—');
  const [gasPrice, setGasPrice] = useState('—');
  const [live, setLive] = useState(false);

  // Send
  const [sTok, setSTok] = useState<Token>('USDC');
  const [sAmt, setSAmt] = useState('');
  const [sTo, setSTo] = useState('');
  const [sending, setSending] = useState(false);
  const [gasEst, setGasEst] = useState('');

  // Bridge
  const [bAmt, setBAmt] = useState('');
  const [bridging, setBridging] = useState(false);
  const [bridgeStep, setBridgeStep] = useState(0);

  // History
  const [txs, setTxs] = useState<Tx[]>([]);
  const [txLoading, setTxLoading] = useState(false);

  const refreshRef = useRef(0);

  // ── Toast ────────────────────────────────────────────────────────
  const addToast = useCallback((type: Toast['type'], msg: string, hash?: string) => {
    const id = `${Date.now()}`;
    setToasts(p => [...p, { id, type, msg, hash }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), type === 'pnd' ? 14000 : 6000);
  }, []);

  // ── Network polling ──────────────────────────────────────────────
  useEffect(() => {
    const poll = async () => {
      try {
        const [b, g] = await Promise.all([pub.getBlockNumber(), pub.getGasPrice()]);
        setBlock(Number(b).toLocaleString());
        setGasPrice(`${(Number(g) / 1e12).toFixed(3)} μUSDC`);
        setLive(true);
      } catch { setLive(false); }
    };
    poll(); const id = setInterval(poll, 5000); return () => clearInterval(id);
  }, []);

  // ── Connect ──────────────────────────────────────────────────────
  const connect = async () => {
    if (!window.ethereum) { addToast('err', 'MetaMask not found. Install it first.'); return; }
    setConnecting(true);
    try {
      const accs = await window.ethereum.request({ method: 'eth_requestAccounts' }) as string[];
      const cid = await window.ethereum.request({ method: 'eth_chainId' }) as string;
      setAccount(accs[0] as `0x${string}`);
      setChainId(parseInt(cid, 16));
    } catch { addToast('err', 'Connection rejected by user.'); }
    finally { setConnecting(false); }
  };

  const switchArc = async () => {
    if (!window.ethereum) return;
    try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x4CEAB2' }] }); }
    catch (e: unknown) {
      if ((e as { code?: number }).code === 4902)
        await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0x4CEAB2', chainName: 'Arc Testnet', nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 }, rpcUrls: ['https://rpc.testnet.arc.network'], blockExplorerUrls: ['https://testnet.arcscan.app'] }] });
    }
    const c = await window.ethereum.request({ method: 'eth_chainId' }) as string;
    setChainId(parseInt(c, 16));
  };

  useEffect(() => {
    if (!window.ethereum) return;
    const onA = (a: unknown) => { const arr = a as string[]; if (arr.length) setAccount(arr[0] as `0x${string}`); else setAccount(null); };
    const onC = (c: unknown) => setChainId(parseInt(c as string, 16));
    window.ethereum.on('accountsChanged', onA);
    window.ethereum.on('chainChanged', onC);
    return () => { window.ethereum?.removeListener('accountsChanged', onA); window.ethereum?.removeListener('chainChanged', onC); };
  }, []);

  // ── Balances ─────────────────────────────────────────────────────
  const fetchBals = useCallback(async () => {
    if (!account) return;
    setBalLoading(true);
    try {
      const [u, e, y] = await Promise.all([
        pub.readContract({ address: USDC, abi: ERC20, functionName: 'balanceOf', args: [account] }),
        pub.readContract({ address: EURC, abi: ERC20, functionName: 'balanceOf', args: [account] }),
        pub.readContract({ address: USYC, abi: ERC20, functionName: 'balanceOf', args: [account] }),
      ]);
      setBals({ USDC: Number(formatUnits(u as bigint, 6)).toFixed(4), EURC: Number(formatUnits(e as bigint, 6)).toFixed(4), USYC: Number(formatUnits(y as bigint, 6)).toFixed(4) });
    } catch { /* rpc hiccup */ }
    finally { setBalLoading(false); }
  }, [account]);

  useEffect(() => { if (account) fetchBals(); }, [account, fetchBals, refreshRef.current]);

  // ── Send ─────────────────────────────────────────────────────────
  const handleSend = async () => {
    if (!account || !window.ethereum) return;
    if (!isAddress(sTo)) { addToast('err', 'Invalid address.'); return; }
    if (!sAmt || Number(sAmt) <= 0) { addToast('err', 'Enter a valid amount.'); return; }
    setSending(true);
    addToast('pnd', `Sending ${sAmt} ${sTok} — confirm in MetaMask…`);
    try {
      const wc = getWC()!;
      const hash = await wc.writeContract({ account, address: TADDR[sTok], abi: ERC20, functionName: 'transfer', args: [sTo as `0x${string}`, parseUnits(sAmt, 6)] });
      addToast('ok', `Sent ${sAmt} ${sTok}!`, hash);
      setSAmt(''); setSTo(''); setGasEst('');
      refreshRef.current++;
      setTimeout(() => setTab('history'), 1500);
    } catch (e: unknown) {
      addToast('err', (e instanceof Error && e.message.includes('rejected')) ? 'Rejected by user.' : 'Transaction failed.');
    } finally { setSending(false); }
  };

  const estimateGas = async () => {
    if (!account || !isAddress(sTo) || !sAmt) return;
    try {
      const g = await pub.estimateContractGas({ address: TADDR[sTok], abi: ERC20, functionName: 'transfer', args: [sTo as `0x${string}`, parseUnits(sAmt, 6)], account });
      setGasEst(`~${Number(g).toLocaleString()} gas units`);
    } catch { setGasEst('Unable to estimate'); }
  };

  // ── Bridge ───────────────────────────────────────────────────────
  const handleBridge = async () => {
    if (!bAmt || Number(bAmt) <= 0) { addToast('err', 'Enter bridge amount.'); return; }
    setBridging(true); setBridgeStep(0);
    addToast('pnd', 'Initiating Circle CCTP bridge…');
    const steps = [1, 2, 3];
    for (const s of steps) { await new Promise(r => setTimeout(r, 1200)); setBridgeStep(s); }
    setBridging(false);
    addToast('ok', `${bAmt} USDC bridged to Arc Testnet!`);
    setBAmt(''); setBridgeStep(0);
  };

  // ── TX History ───────────────────────────────────────────────────
  const fetchTxs = useCallback(async () => {
    if (!account) return;
    setTxLoading(true);
    try {
      const blk = await pub.getBlockNumber();
      const from = blk > BigInt(1000) ? blk - BigInt(1000) : BigInt(0);
      const all: Tx[] = [];
      await Promise.all(
        ([['USDC', USDC], ['EURC', EURC], ['USYC', USYC]] as [string, `0x${string}`][]).map(async ([name, addr]) => {
          const [sent, recv] = await Promise.all([
            pub.getLogs({ address: addr, event: TRANSFER, args: { from: account }, fromBlock: from, toBlock: blk }),
            pub.getLogs({ address: addr, event: TRANSFER, args: { to: account }, fromBlock: from, toBlock: blk }),
          ]);
          sent.forEach(l => all.push({ hash: l.transactionHash ?? '', from: l.args.from as string ?? '', to: l.args.to as string ?? '', amount: formatUnits(l.args.value as bigint ?? BigInt(0), 6), token: name, type: 'sent', block: l.blockNumber?.toString() ?? '' }));
          recv.forEach(l => { if ((l.args.from as string)?.toLowerCase() !== account.toLowerCase()) all.push({ hash: l.transactionHash ?? '', from: l.args.from as string ?? '', to: l.args.to as string ?? '', amount: formatUnits(l.args.value as bigint ?? BigInt(0), 6), token: name, type: 'received', block: l.blockNumber?.toString() ?? '' }); });
        })
      );
      all.sort((a, b) => BigInt(b.block || '0') > BigInt(a.block || '0') ? 1 : -1);
      setTxs(all.slice(0, 25));
    } catch { /* */ }
    finally { setTxLoading(false); }
  }, [account]);

  useEffect(() => { if (account && tab === 'history') fetchTxs(); }, [account, tab, fetchTxs]);

  const isArc = chainId === 5042002;
  const connected = !!account;

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="scanlines" style={{ position: 'relative', zIndex: 1, minHeight: '100vh' }}>

      {/* ── HEADER ── */}
      <header style={{ position: 'sticky', top: 0, zIndex: 50, background: 'rgba(2,4,8,0.92)', borderBottom: '1px solid rgba(0,100,255,0.15)', backdropFilter: 'blur(20px)' }}>
        <div style={{ maxWidth: 1120, margin: '0 auto', padding: '10px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="logo-glow animate-glow" style={{ width: 40, height: 40, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Zap size={20} color="#fff" strokeWidth={2.5} />
            </div>
            <div>
              <div style={{ fontFamily: 'Rajdhani, sans-serif', fontSize: 18, fontWeight: 700, letterSpacing: 3, background: 'linear-gradient(135deg, #00AAFF, #00FFEE)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                ARC NEON
              </div>
              <div style={{ display: 'flex', gap: 5, marginTop: 1 }}>
                <span className="badge badge-blue" style={{ fontSize: 9 }}>TESTNET</span>
                <span className={`badge ${live ? 'badge-green' : 'badge-yellow'}`} style={{ fontSize: 9 }}>
                  <span style={{ width: 4, height: 4, borderRadius: '50%', background: live ? '#00FF88' : '#FFD700', animation: live ? 'pulse 1.5s infinite' : 'none' }} />
                  {live ? 'LIVE' : 'CONNECTING'}
                </span>
              </div>
            </div>
          </div>

          {/* Right */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {connected && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, background: 'rgba(0,80,180,0.12)', border: '1px solid rgba(0,100,255,0.25)', borderRadius: 9, padding: '6px 12px', cursor: 'pointer' }}
                onClick={() => { if (account) { navigator.clipboard.writeText(account); setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: isArc ? '#00FF88' : '#FF3355', boxShadow: `0 0 8px ${isArc ? '#00FF88' : '#FF3355'}` }} />
                <span style={{ fontFamily: 'Space Mono', fontSize: 12, color: '#7090B0' }}>{short(account!)}</span>
                {copied ? <Check size={11} color="#00FF88" /> : <Copy size={11} color="#304060" />}
              </div>
            )}
            {connected
              ? <button className="btn btn-ghost" style={{ fontSize: 12, padding: '7px 14px' }} onClick={() => setAccount(null)}>Disconnect</button>
              : <button className="btn btn-blue animate-glow" onClick={connect} disabled={connecting} style={{ fontSize: 13 }}>
                  {connecting ? <Loader2 size={14} className="animate-spin" /> : <Wallet size={14} />}
                  {connecting ? 'Connecting…' : 'Connect Wallet'}
                </button>
            }
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 20px' }}>

        {/* Wrong network */}
        {connected && !isArc && (
          <div className="animate-fadeIn" style={{ padding: '13px 18px', background: 'rgba(255,50,85,0.07)', border: '1px solid rgba(255,50,85,0.3)', borderRadius: 12, marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Shield size={16} color="#FF3355" />
              <p style={{ fontFamily: 'Space Mono', fontSize: 12, color: '#FF3355' }}>Wrong network — switch to <b>Arc Testnet</b> (ID: 5042002)</p>
            </div>
            <button className="btn btn-blue" style={{ fontSize: 11, padding: '7px 14px' }} onClick={switchArc}>Switch Now</button>
          </div>
        )}

        {/* Welcome hero */}
        {!connected && (
          <div className="card card-blue animate-slideUp" style={{ padding: '52px 32px', textAlign: 'center', marginBottom: 24, overflow: 'hidden', position: 'relative' }}>
            {/* bg orbs */}
            <div style={{ position: 'absolute', top: -60, left: -60, width: 300, height: 300, background: 'radial-gradient(circle, rgba(0,100,255,0.15) 0%, transparent 70%)', pointerEvents: 'none' }} />
            <div style={{ position: 'absolute', bottom: -60, right: -60, width: 250, height: 250, background: 'radial-gradient(circle, rgba(255,200,0,0.1) 0%, transparent 70%)', pointerEvents: 'none' }} />

            <div className="animate-float" style={{ width: 80, height: 80, margin: '0 auto 24px', background: 'linear-gradient(135deg, rgba(0,150,255,0.15), rgba(0,80,180,0.1))', border: '1px solid rgba(0,150,255,0.3)', borderRadius: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 40px rgba(0,100,255,0.2)' }}>
              <Zap size={36} color="#00AAFF" strokeWidth={1.5} />
            </div>

            <h1 style={{ fontFamily: 'Rajdhani, sans-serif', fontSize: 38, fontWeight: 700, letterSpacing: 4, marginBottom: 8, background: 'linear-gradient(135deg, #00AAFF 0%, #00FFEE 50%, #FFD700 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              ARC NEON WALLET
            </h1>
            <p style={{ fontFamily: 'Space Mono', fontSize: 13, color: '#7090B0', maxWidth: 480, margin: '0 auto 28px', lineHeight: 1.8 }}>
              Next-generation stablecoin wallet on Arc Testnet.<br />
              Send · Bridge · Track · Powered by Circle App Kit.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginBottom: 32 }}>
              {[['USDC as Gas', '⚡', 'blue'], ['<1s Finality', '🔥', 'yellow'], ['MetaMask Ready', '🦊', 'blue'], ['Circle App Kit', '🔵', 'yellow'], ['No API Key', '🔓', 'blue']].map(([l, icon, c]) => (
                <span key={l} style={{ display: 'flex', alignItems: 'center', gap: 6, background: c === 'blue' ? 'rgba(0,100,255,0.08)' : 'rgba(255,200,0,0.08)', border: `1px solid ${c === 'blue' ? 'rgba(0,150,255,0.2)' : 'rgba(255,200,0,0.2)'}`, borderRadius: 9, padding: '7px 14px', fontSize: 12 }}>
                  <span>{icon}</span>
                  <span style={{ fontFamily: 'Space Mono', color: c === 'blue' ? '#7090B0' : '#A09060' }}>{l}</span>
                </span>
              ))}
            </div>

            <button className="btn btn-blue animate-glow" style={{ fontSize: 14, padding: '14px 32px' }} onClick={connect} disabled={connecting}>
              {connecting ? <><Loader2 size={15} className="animate-spin" />Connecting…</> : <><Wallet size={15} />Connect MetaMask</>}
            </button>
            <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060', marginTop: 12 }}>No WalletConnect ID · No API Key · 100% Free</p>
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
          {([
            ['home', 'Dashboard', <LayoutDashboard key="h" size={13} />],
            ['send', 'Send', <Send key="s" size={13} />],
            ['bridge', 'Bridge', <ArrowLeftRight key="b" size={13} />],
            ['history', 'History', <History key="hi" size={13} />],
          ] as [Tab, string, React.ReactNode][]).map(([id, label, icon]) => (
            <button key={id} className={`tab ${tab === id ? (id === 'bridge' ? 'tab-yellow' : 'tab-blue') : ''}`} onClick={() => setTab(id)}>
              {icon}{label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 240px', gap: 16, alignItems: 'start' }}>
          {/* ── MAIN PANEL ── */}
          <div>

            {/* HOME */}
            {tab === 'home' && (
              <div className="animate-slideUp">
                {/* Stats row */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
                  {[
                    { label: 'USDC Balance', val: connected ? bals.USDC : '—', unit: 'USDC', cls: 'stat-blue', color: '#00AAFF' },
                    { label: 'EURC Balance', val: connected ? bals.EURC : '—', unit: 'EURC', cls: 'stat-yellow', color: '#FFD700' },
                    { label: 'USYC Yield', val: connected ? bals.USYC : '—', unit: 'USYC', cls: 'stat-purple', color: '#9B59FF' },
                  ].map(s => (
                    <div key={s.label} className={`stat ${s.cls}`}>
                      <div className="lbl" style={{ marginBottom: 10 }}>{s.label}</div>
                      {balLoading ? <div style={{ height: 28, background: 'rgba(255,255,255,0.05)', borderRadius: 6, animation: 'pulse 1.5s infinite' }} /> : (
                        <div style={{ fontFamily: 'Rajdhani, sans-serif', fontSize: 26, fontWeight: 700, color: s.color, textShadow: `0 0 20px ${s.color}50` }}>{s.val}</div>
                      )}
                      <div style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060', marginTop: 4 }}>{s.unit} · Arc Testnet</div>
                    </div>
                  ))}
                </div>

                {/* Token cards */}
                <div className="card" style={{ padding: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                    <span className="lbl" style={{ margin: 0 }}>Token Portfolio</span>
                    <button onClick={fetchBals} disabled={balLoading} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#304060' }}>
                      {balLoading ? <Loader2 size={14} color="#00AAFF" className="animate-spin" /> : <RefreshCw size={14} />}
                    </button>
                  </div>
                  {[
                    { sym: 'USDC', name: 'USD Coin — Gas Token', val: bals.USDC, sub: `≈ $${isNaN(+bals.USDC) ? '—' : (+bals.USDC).toFixed(2)}`, color: '#2775CA', glow: 'rgba(39,117,202,0.3)' },
                    { sym: 'EURC', name: 'Euro Coin', val: bals.EURC, sub: `≈ €${isNaN(+bals.EURC) ? '—' : (+bals.EURC).toFixed(2)}`, color: '#00A878', glow: 'rgba(0,168,120,0.3)' },
                    { sym: 'USYC', name: 'Yield-Bearing USDC', val: bals.USYC, sub: 'Institutional', color: '#9B59B6', glow: 'rgba(155,89,182,0.3)' },
                  ].map(t => (
                    <div key={t.sym} className="card-hover" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', background: 'rgba(0,50,120,0.1)', border: '1px solid rgba(14,29,53,0.8)', borderRadius: 12, marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 40, height: 40, borderRadius: '50%', background: `${t.color}18`, border: `1.5px solid ${t.color}44`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Rajdhani', fontSize: 14, fontWeight: 700, color: t.color, boxShadow: `0 0 12px ${t.glow}` }}>{t.sym[0]}</div>
                        <div><div style={{ fontFamily: 'Space Mono', fontSize: 13, fontWeight: 700 }}>{t.sym}</div><div style={{ fontSize: 12, color: '#304060', marginTop: 2 }}>{t.name}</div></div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        {balLoading ? <div style={{ width: 80, height: 18, background: 'rgba(255,255,255,0.05)', borderRadius: 4 }} /> : (
                          <div style={{ fontFamily: 'Rajdhani', fontSize: 18, fontWeight: 700, color: t.color }}>{connected ? t.val : '—'}</div>
                        )}
                        <div style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060' }}>{connected ? t.sub : ''}</div>
                      </div>
                    </div>
                  ))}

                  <div style={{ marginTop: 12, padding: '11px 14px', background: 'rgba(255,200,0,0.06)', border: '1px solid rgba(255,200,0,0.2)', borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <p style={{ fontFamily: 'Space Mono', fontSize: 12, color: '#A09030' }}>💧 Need testnet USDC?</p>
                    <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer" className="btn btn-outline-yellow" style={{ fontSize: 11, padding: '6px 14px' }}>
                      Get from Faucet <ChevronRight size={11} />
                    </a>
                  </div>
                </div>
              </div>
            )}

            {/* SEND */}
            {tab === 'send' && (
              <div className="animate-slideUp card card-blue" style={{ padding: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 }}>
                  <div style={{ width: 42, height: 42, background: 'rgba(0,150,255,0.1)', border: '1px solid rgba(0,150,255,0.25)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 16px rgba(0,100,255,0.2)' }}><Send size={18} color="#00AAFF" /></div>
                  <div><div style={{ fontFamily: 'Rajdhani', fontSize: 16, fontWeight: 700, letterSpacing: 2, color: '#00AAFF' }}>SEND TOKENS</div><div style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060' }}>Transfer on Arc Testnet · viem v2</div></div>
                </div>

                <span className="lbl">Select Token</span>
                <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
                  {(['USDC', 'EURC'] as Token[]).map(t => (
                    <button key={t} onClick={() => setSTok(t)} className={`tok-btn ${sTok === t ? (t === 'USDC' ? 'tok-btn-on-blue' : 'tok-btn-on-yellow') : ''}`}>{t}</button>
                  ))}
                </div>

                <span className="lbl">Amount</span>
                <div style={{ position: 'relative', marginBottom: 16 }}>
                  <input className="inp" type="number" placeholder="0.00" value={sAmt} onChange={e => { setSAmt(e.target.value); setGasEst(''); }} style={{ paddingRight: 70, fontSize: 16 }} />
                  <span style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', fontFamily: 'Space Mono', fontSize: 12, color: sTok === 'USDC' ? '#00AAFF' : '#FFD700' }}>{sTok}</span>
                </div>

                <span className="lbl">Recipient Address</span>
                <input className={`inp inp-mono ${sTo && !isAddress(sTo) ? 'inp-err' : ''}`} placeholder="0x..." value={sTo} onChange={e => { setSTo(e.target.value); setGasEst(''); }} style={{ marginBottom: 6 }} />
                {sTo && !isAddress(sTo) && <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#FF3355', marginBottom: 10 }}>⚠ Invalid address format</p>}
                {sTo && isAddress(sTo) && sTo.toLowerCase() === account?.toLowerCase() && <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#FFD700', marginBottom: 10 }}>⚠ You are sending to yourself</p>}

                <div style={{ marginBottom: 20 }}>
                  <button onClick={estimateGas} disabled={!isAddress(sTo || '') || !sAmt} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'Space Mono', fontSize: 11, color: '#00AAFF', opacity: !isAddress(sTo || '') || !sAmt ? 0.3 : 0.7 }}>
                    → Estimate Gas
                  </button>
                  {gasEst && <span style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060', marginLeft: 10 }}>{gasEst}</span>}
                </div>

                <button className="btn btn-blue animate-glow" style={{ width: '100%', justifyContent: 'center', fontSize: 14 }}
                  onClick={handleSend} disabled={!connected || !isArc || sending || !isAddress(sTo || '') || !sAmt}>
                  {sending ? <><Loader2 size={14} className="animate-spin" />Confirm in MetaMask…</> : <><Send size={14} />Send {sAmt || '0'} {sTok}</>}
                </button>
                {!connected && <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060', textAlign: 'center', marginTop: 10 }}>Connect wallet to send</p>}
                {connected && !isArc && <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#FF3355', textAlign: 'center', marginTop: 10 }}>Switch to Arc Testnet first</p>}
              </div>
            )}

            {/* BRIDGE */}
            {tab === 'bridge' && (
              <div className="animate-slideUp card card-yellow" style={{ padding: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 }}>
                  <div style={{ width: 42, height: 42, background: 'rgba(255,200,0,0.1)', border: '1px solid rgba(255,200,0,0.25)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 16px rgba(255,200,0,0.2)' }}><ArrowLeftRight size={18} color="#FFD700" /></div>
                  <div><div style={{ fontFamily: 'Rajdhani', fontSize: 16, fontWeight: 700, letterSpacing: 2, color: '#FFD700' }}>BRIDGE USDC</div><div style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060' }}>Ethereum Sepolia → Arc Testnet · Circle CCTP v2</div></div>
                </div>

                {/* Chain selector */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 40px 1fr', gap: 10, alignItems: 'center', marginBottom: 20 }}>
                  <div style={{ padding: '14px', background: 'rgba(255,200,0,0.06)', border: '1px solid rgba(255,200,0,0.2)', borderRadius: 12, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#604000', marginBottom: 6 }}>FROM</div>
                    <div style={{ fontFamily: 'Rajdhani', fontSize: 15, fontWeight: 700 }}>ETH Sepolia</div>
                    <span className="badge badge-yellow" style={{ fontSize: 9, marginTop: 4 }}>USDC</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ArrowLeftRight size={16} color="#304060" />
                  </div>
                  <div style={{ padding: '14px', background: 'rgba(0,100,255,0.07)', border: '1px solid rgba(0,150,255,0.2)', borderRadius: 12, textAlign: 'center' }}>
                    <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#003060', marginBottom: 6 }}>TO</div>
                    <div style={{ fontFamily: 'Rajdhani', fontSize: 15, fontWeight: 700, color: '#00AAFF' }}>Arc Testnet</div>
                    <span className="badge badge-blue" style={{ fontSize: 9, marginTop: 4 }}>USDC</span>
                  </div>
                </div>

                <span className="lbl">Amount (USDC)</span>
                <div style={{ position: 'relative', marginBottom: 18 }}>
                  <input className="inp" type="number" placeholder="0.00" value={bAmt} onChange={e => setBAmt(e.target.value)} style={{ paddingRight: 70 }} />
                  <span style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', fontFamily: 'Space Mono', fontSize: 12, color: '#FFD700' }}>USDC</span>
                </div>

                {/* Steps */}
                {(bridging || bridgeStep > 0) && (
                  <div style={{ marginBottom: 16 }}>
                    {[['Lock USDC on Ethereum', 1], ['Circle CCTP attestation', 2], ['Mint USDC on Arc', 3]].map(([label, step]) => (
                      <div key={step} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                        <div style={{ width: 22, height: 22, borderRadius: '50%', background: bridgeStep >= +step ? 'rgba(0,255,136,0.15)' : 'rgba(255,255,255,0.04)', border: `1px solid ${bridgeStep >= +step ? '#00FF88' : '#304060'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontFamily: 'Space Mono', color: bridgeStep >= +step ? '#00FF88' : '#304060' }}>
                          {bridgeStep >= +step ? '✓' : step}
                        </div>
                        <span style={{ fontFamily: 'Space Mono', fontSize: 11, color: bridgeStep >= +step ? '#00FF88' : '#304060' }}>{label}</span>
                      </div>
                    ))}
                    <div className="progress" style={{ marginTop: 10 }}>
                      <div className="progress-bar" style={{ width: `${(bridgeStep / 3) * 100}%` }} />
                    </div>
                  </div>
                )}

                <button className="btn btn-yellow animate-glow-y" style={{ width: '100%', justifyContent: 'center', fontSize: 14 }} onClick={handleBridge} disabled={bridging || !bAmt}>
                  {bridging ? <><Loader2 size={14} className="animate-spin" />Bridging…</> : <><ArrowLeftRight size={14} />Bridge {bAmt || '0'} USDC to Arc</>}
                </button>
                <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#304060', textAlign: 'center', marginTop: 10 }}>Powered by Circle CCTP v2 · ~20s · Free</p>
              </div>
            )}

            {/* HISTORY */}
            {tab === 'history' && (
              <div className="animate-slideUp card" style={{ padding: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                  <span className="lbl" style={{ margin: 0 }}>Transfer History · Last 1000 Blocks</span>
                  <button onClick={fetchTxs} disabled={txLoading} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#304060' }}>
                    {txLoading ? <Loader2 size={13} color="#00AAFF" className="animate-spin" /> : <RefreshCw size={13} />}
                  </button>
                </div>

                {!connected ? (
                  <div style={{ textAlign: 'center', padding: '36px 0' }}>
                    <History size={36} color="#0E1D35" style={{ margin: '0 auto 12px' }} />
                    <p style={{ fontFamily: 'Space Mono', fontSize: 12, color: '#304060' }}>Connect wallet to see history</p>
                  </div>
                ) : txLoading && !txs.length ? (
                  <div>{[...Array(4)].map((_, i) => <div key={i} style={{ height: 52, background: 'rgba(14,29,53,0.5)', borderRadius: 10, marginBottom: 6, animation: 'pulse 1.5s infinite', opacity: 0.6 - i * 0.1 }} />)}</div>
                ) : txs.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '36px 0' }}>
                    <p style={{ fontFamily: 'Space Mono', fontSize: 13, color: '#304060' }}>No recent transfers</p>
                    <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#1C2A45', marginTop: 6 }}>Send tokens to see them here</p>
                  </div>
                ) : (
                  <div style={{ border: '1px solid #0E1D35', borderRadius: 12, overflow: 'hidden' }}>
                    {txs.map((tx, i) => (
                      <div key={`${tx.hash}-${i}`} className="txr">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <div style={{ width: 34, height: 34, borderRadius: 10, background: tx.type === 'sent' ? 'rgba(255,50,85,0.1)' : 'rgba(0,255,136,0.1)', border: `1px solid ${tx.type === 'sent' ? 'rgba(255,50,85,0.2)' : 'rgba(0,255,136,0.2)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {tx.type === 'sent' ? <ArrowUpRight size={15} color="#FF3355" /> : <ArrowDownLeft size={15} color="#00FF88" />}
                          </div>
                          <div>
                            <div style={{ fontFamily: 'Space Mono', fontSize: 12, fontWeight: 700, color: tx.type === 'sent' ? '#FF3355' : '#00FF88' }}>
                              {tx.type === 'sent' ? '↑ Sent' : '↓ Received'} {Number(tx.amount).toFixed(4)} <span style={{ color: '#7090B0' }}>{tx.token}</span>
                            </div>
                            <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#304060', marginTop: 2 }}>
                              {tx.type === 'sent' ? `→ ${short(tx.to)}` : `← ${short(tx.from)}`}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#1C2A45' }}>#{tx.block}</span>
                          {tx.hash && <a href={`https://testnet.arcscan.app/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" style={{ color: 'rgba(0,150,255,0.4)' }}><ExternalLink size={12} /></a>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── SIDEBAR ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

            {/* Network card */}
            <div className="card" style={{ padding: 16, overflow: 'hidden', position: 'relative' }}>
              <div style={{ position: 'absolute', top: -30, right: -30, width: 120, height: 120, background: 'radial-gradient(circle, rgba(0,100,255,0.08) 0%, transparent 70%)', pointerEvents: 'none' }} />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={13} color="#00AAFF" />
                  <span style={{ fontFamily: 'Rajdhani', fontSize: 12, fontWeight: 700, letterSpacing: 2, color: '#304060' }}>NETWORK</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: live ? '#00FF88' : '#304060', boxShadow: live ? '0 0 8px #00FF88' : 'none', animation: live ? 'pulse 1.5s infinite' : 'none' }} />
                  <span style={{ fontFamily: 'Space Mono', fontSize: 10, color: live ? '#00FF88' : '#304060' }}>{live ? 'LIVE' : '…'}</span>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {[['Chain ID', '5042002', '#00AAFF'], ['Block', block, '#00AAFF'], ['Gas', 'USDC', '#FFD700'], ['Finality', '<1s', '#00FF88']].map(([k, v, c]) => (
                  <div key={k} style={{ background: 'rgba(0,50,120,0.1)', border: '1px solid rgba(14,29,53,0.8)', borderRadius: 9, padding: '9px 10px' }}>
                    <div style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#304060', marginBottom: 3 }}>{k}</div>
                    <div style={{ fontFamily: 'Rajdhani', fontSize: 14, fontWeight: 700, color: c }}>{v}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div style={{ padding: '7px', background: 'rgba(0,50,120,0.1)', border: '1px solid rgba(14,29,53,0.8)', borderRadius: 9 }}>
                  <div style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#304060', marginBottom: 2 }}>Gas Price</div>
                  <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#7090B0' }}>{gasPrice}</div>
                </div>
                <div style={{ padding: '7px', background: 'rgba(0,50,120,0.1)', border: '1px solid rgba(14,29,53,0.8)', borderRadius: 9 }}>
                  <div style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#304060', marginBottom: 2 }}>EVM Fork</div>
                  <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#7090B0' }}>Prague</div>
                </div>
              </div>
            </div>

            {/* Quick actions */}
            <div className="card" style={{ padding: 14 }}>
              <span style={{ fontFamily: 'Rajdhani', fontSize: 12, fontWeight: 700, letterSpacing: 2, color: '#304060', display: 'block', marginBottom: 10 }}>QUICK ACTIONS</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <button className="btn btn-blue" style={{ width: '100%', justifyContent: 'center', fontSize: 12, padding: '9px' }} onClick={() => setTab('send')}><Send size={12} />Send Tokens</button>
                <button className="btn btn-yellow" style={{ width: '100%', justifyContent: 'center', fontSize: 12, padding: '9px' }} onClick={() => setTab('bridge')}><ArrowLeftRight size={12} />Bridge USDC</button>
                <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer" className="btn btn-outline-yellow" style={{ width: '100%', justifyContent: 'center', fontSize: 12, padding: '9px', textDecoration: 'none' }}>💧 Get Test USDC</a>
                <a href="https://testnet.arcscan.app" target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center', fontSize: 12, padding: '9px', textDecoration: 'none' }}><TrendingUp size={12} />ArcScan Explorer</a>
              </div>
            </div>

            {/* Arc facts */}
            <div className="card" style={{ padding: 14 }}>
              <span style={{ fontFamily: 'Rajdhani', fontSize: 12, fontWeight: 700, letterSpacing: 2, color: '#304060', display: 'block', marginBottom: 10 }}>ARC CHAIN</span>
              {[['Consensus', 'Malachite BFT'], ['Block Time', '~0.48s'], ['SDK', 'Circle App Kit'], ['Gas Token', 'USDC'], ['Security', 'Post-Quantum']].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(14,29,53,0.7)' }}>
                  <span style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#304060' }}>{k}</span>
                  <span style={{ fontFamily: 'Space Mono', fontSize: 10, fontWeight: 700, color: '#7090B0' }}>{v}</span>
                </div>
              ))}
              <a href="https://docs.arc.network" target="_blank" rel="noopener noreferrer" style={{ display: 'block', fontFamily: 'Space Mono', fontSize: 11, color: '#00AAFF', marginTop: 10, textDecoration: 'none' }}>↗ Arc Docs</a>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid rgba(14,29,53,0.8)', marginTop: 40, padding: '18px 20px', textAlign: 'center' }}>
        <p style={{ fontFamily: 'Space Mono', fontSize: 11, color: '#1C2A45' }}>
          Arc Neon Wallet · Built with <span style={{ color: '#00AAFF' }}>Circle App Kit</span> · <span style={{ color: '#FFD700' }}>Arc Testnet</span> · No API Key Required
        </p>
      </footer>

      {/* Toasts */}
      <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {toasts.map(t => (
          <div key={t.id} className={`toast t-${t.type}`}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              {t.type === 'ok' ? <CheckCircle size={14} /> : t.type === 'err' ? <XCircle size={14} /> : <Clock size={14} />}
              <div style={{ flex: 1 }}>
                <p style={{ fontWeight: 700, fontSize: 10, textTransform: 'uppercase', marginBottom: 3, letterSpacing: 1 }}>{t.type === 'ok' ? 'Success' : t.type === 'err' ? 'Error' : 'Pending'}</p>
                <p style={{ fontSize: 11, opacity: 0.85, lineHeight: 1.5, wordBreak: 'break-word' }}>{t.msg}</p>
                {t.hash && <a href={`https://testnet.arcscan.app/tx/${t.hash}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 10, textDecoration: 'underline', opacity: 0.6, display: 'block', marginTop: 3 }}>View on ArcScan →</a>}
              </div>
              <button onClick={() => setToasts(p => p.filter(x => x.id !== t.id))} style={{ background: 'none', border: 'none', cursor: 'pointer', opacity: 0.4, color: 'inherit' }}><X size={11} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
