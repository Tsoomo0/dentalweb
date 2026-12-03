import { router } from '@inertiajs/react';
import { Snowflake, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';

/**
 * Шинэ жилийн чимэглэл: цас, Өвлийн өвгөний чарга, мэндчилгээ.
 * Хэрэглэгч тус бүрийг баруун доод буланд байгаа ❄ товчоор асааж/унтрааж болно (localStorage).
 * Зөвхөн 12/01 – 01/15 хооронд идэвхтэй.
 */

const STORAGE_KEY = 'holiday-decor-settings';
const GREETED_KEY = 'holiday-decor-greeted';

type Message = { kicker: string; title: string; headline: string; text: string };

/** 4 тоглоом — 4 мэндчилгээ (ORNAMENT_KINDS-тэй ижил дараалал). 0 дахь нь нээхэд гарах үндсэн мэндчилгээ. */
const MESSAGES: Message[] = [
    {
        kicker: 'Happy',
        title: 'New Year',
        headline: 'Шинэ оны мэнд хүргэе! 🎆',
        text: '2027 он танд эрүүл энх, сайн сайхан бүхнийг авчрах болтугай.',
    },
    {
        kicker: 'Keep',
        title: 'Smiling',
        headline: 'Инээмсэглэл дүүрэн жил болог 😊',
        text: 'Шинэ онд өдөр бүр тань инээд хөөр, баяр баясгалангаар дүүрэн байх болтугай.',
    },
    {
        kicker: 'Wish upon',
        title: 'a Star',
        headline: 'Хүсэл мөрөөдөл тань биелэг ⭐',
        text: 'Шинэ онд зорьсон бүхэн тань бүтэж, амжилт бүтээл дүүрэн байх болтугай.',
    },
    {
        kicker: 'Thank',
        title: 'You',
        headline: 'Танд баярлалаа 🔔',
        text: 'Энэ жил бидэнтэй хамт байсан танд чин сэтгэлийн талархал илэрхийлье.',
    },
];

type Point = { x: number; y: number };

function centerOf(el: Element): Point {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

type Settings = { snow: boolean; santa: boolean; greeting: boolean; ornaments: boolean };
const DEFAULT_SETTINGS: Settings = { snow: true, santa: true, greeting: true, ornaments: true };

/**
 * Хуудсаас хамааран чимэглэлийн горим:
 *  - 'erp'    — нэвтэрсэн ажилчид: бүх чимэглэл + ❄ тохиргооны товч
 *  - 'public' — public сайт, нэвтрэх хуудас: бүх чимэглэл, тохиргооны товчгүй
 *  - 'none'   — өвчтөн гарын үсэг зурах, хэвлэх хуудас: юу ч гарахгүй
 */
const HIDDEN_PAGES: RegExp[] = [
    /^consents\//, // өвчтөний зөвшөөрлийн хуудас
    /^entries\/remote-sign$/,
    /^reception\/consents\/phone$/, // өвчтөн утсан дээр гарын үсэг зурдаг
    /print$/,
];
const PUBLIC_PAGES: RegExp[] = [
    /^(welcome|about|articles|booking|contact|doctors|gallery|job-application|payment|services|PublicSocialForm)$/,
    /^auth\//,
];

type InertiaPageLike = { component: string; props: Record<string, unknown> };
type DecorMode = 'erp' | 'public' | 'none';

function decorModeFor(page: InertiaPageLike): DecorMode {
    if (HIDDEN_PAGES.some((re) => re.test(page.component))) return 'none';
    if (PUBLIC_PAGES.some((re) => re.test(page.component))) return 'public';
    const auth = page.props.auth as { user?: unknown; chat_user_id?: unknown } | undefined;
    return auth?.user || auth?.chat_user_id ? 'erp' : 'public';
}

function isHolidaySeason(now = new Date()): boolean {
    const m = now.getMonth(); // 0-based
    const d = now.getDate();
    return m === 11 || (m === 0 && d <= 15);
}

function loadSettings(): Settings {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
        /* ignore */
    }
    return DEFAULT_SETTINGS;
}

function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function HolidayDecorations({ initialPage }: { initialPage: InertiaPageLike }) {
    const [mode, setMode] = useState<DecorMode>(() => decorModeFor(initialPage));

    // Inertia хуудас солигдох бүрт горимыг дахин тодорхойлно
    useEffect(() => router.on('navigate', (event) => setMode(decorModeFor(event.detail.page))), []);

    if (mode === 'none') return null;
    return <HolidayDecorationsInner key={mode} controls={mode === 'erp'} />;
}

/** controls=false (public) үед ❄ тохиргоо харагдахгүй, бүх чимэглэл анхдагчаараа асаалттай. */
function HolidayDecorationsInner({ controls }: { controls: boolean }) {
    const [ready, setReady] = useState(false);
    const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
    const [menuOpen, setMenuOpen] = useState(false);
    // Одоо харагдаж буй мэндчилгээ (MESSAGES-ийн индекс); key нь дахин дарахад анимэйшнийг сэргээнэ
    // origin: баннер цацарч гарах цэг (тоглоомын төв). null бол баруун доод буланд гарна.
    // closing: тоглоом руугаа буцаж орох анимэйшн явж байна
    const [banner, setBanner] = useState<{ idx: number; key: number; origin: Point | null; closing?: boolean } | null>(null);
    const showBanner = useCallback((idx: number, origin: Point | null = null) => {
        setMenuOpen(false);
        setBanner((prev) => {
            // Нээлттэй байгаа тоглоомоо дахин дарвал хаагдана
            if (prev && prev.idx === idx && prev.origin && !prev.closing) return { ...prev, closing: true };
            return { idx: idx % MESSAGES.length, key: (prev?.key ?? 0) + 1, origin };
        });
    }, []);
    const closeBanner = useCallback(() => {
        setBanner((prev) => (prev?.origin ? { ...prev, closing: true } : null));
    }, []);
    const reducedMotion = useRef(false);

    useEffect(() => {
        if (!isHolidaySeason()) return;
        reducedMotion.current = prefersReducedMotion();
        // Public талд ажилтны хувийн тохиргоо нөлөөлөхгүй — үйлчлүүлэгч бүгдийг харна
        setSettings(controls ? loadSettings() : DEFAULT_SETTINGS);
        setReady(true);
    }, [controls]);

    const update = (patch: Partial<Settings>) => {
        setSettings((prev) => {
            const next = { ...prev, ...patch };
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            } catch {
                /* ignore */
            }
            return next;
        });
    };

    // Мэндчилгээ: session бүрт нэг удаа автоматаар зөөлөн гарч ирнэ
    useEffect(() => {
        if (!ready || !settings.greeting) return;
        if (sessionStorage.getItem(GREETED_KEY)) return;
        const t = window.setTimeout(() => {
            sessionStorage.setItem(GREETED_KEY, '1');
            // Эхний тоглоом байвал түүнээс цацарч гарна
            const first = document.querySelector('[data-hd-ornament="0"]');
            showBanner(0, first ? centerOf(first) : null);
        }, 1200);
        return () => window.clearTimeout(t);
    }, [ready, settings.greeting, showBanner]);

    if (!ready) return null;

    return (
        <div className="print:hidden">
            <style>{KEYFRAMES}</style>

            {settings.snow && <SnowCanvas reduced={reducedMotion.current} />}

            {settings.ornaments && <Garland onPick={showBanner} />}

            {banner?.origin && !menuOpen && (
                <BurstBanner
                    key={banner.key}
                    origin={banner.origin}
                    message={MESSAGES[banner.idx]}
                    closing={!!banner.closing}
                    onClose={closeBanner}
                    onClosed={() => setBanner(null)}
                />
            )}

            {settings.santa && <SantaLoop />}

            <div className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-[70] flex flex-col items-end gap-3 md:bottom-5">
                {banner && !banner.origin && !menuOpen && (
                    <GreetingCard key={banner.key} message={MESSAGES[banner.idx]} onClose={() => setBanner(null)} />
                )}

                {controls && menuOpen && (
                    <div className="hd-pop border-border bg-card text-card-foreground w-64 rounded-2xl border p-4 shadow-xl">
                        <div className="mb-3 flex items-center justify-between">
                            <p className="text-sm font-semibold">🎄 Баярын чимэглэл</p>
                            <button
                                type="button"
                                onClick={() => setMenuOpen(false)}
                                className="text-muted-foreground hover:bg-muted rounded-md p-1"
                                aria-label="Хаах"
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                        <div className="space-y-1">
                            <ToggleRow label="❄️ Цас орох" checked={settings.snow} onChange={(v) => update({ snow: v })} />
                            <ToggleRow label="🎄 Гирлянд, тоглоом" checked={settings.ornaments} onChange={(v) => update({ ornaments: v })} />
                            <ToggleRow label="🎅 Өвлийн өвгөн" checked={settings.santa} onChange={(v) => update({ santa: v })} />
                            <ToggleRow label="💌 Нээхэд мэндчилгээ" checked={settings.greeting} onChange={(v) => update({ greeting: v })} />
                        </div>
                    </div>
                )}

                {controls && (
                    <button
                        type="button"
                        onClick={() => setMenuOpen((o) => !o)}
                        className="group border-border bg-card/90 flex size-10 items-center justify-center rounded-full border text-sky-500 shadow-lg backdrop-blur transition hover:scale-105 hover:text-sky-600"
                        aria-label="Баярын чимэглэлийн тохиргоо"
                        title="Баярын чимэглэл"
                    >
                        <Snowflake className="size-5 transition-transform duration-700 group-hover:rotate-180" />
                    </button>
                )}
            </div>
        </div>
    );
}

/* ───────────────────────── Цас ───────────────────────── */

type Flake = { x: number; y: number; r: number; vy: number; sway: number; phase: number; o: number };

function SnowCanvas({ reduced }: { reduced: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let w = 0;
        let h = 0;
        let flakes: Flake[] = [];
        let raf = 0;
        let isDark = document.documentElement.classList.contains('dark');

        const makeFlake = (randomY: boolean): Flake => {
            const r = Math.random() * 2.2 + 1;
            return {
                x: Math.random() * w,
                y: randomY ? Math.random() * h : -10,
                r,
                vy: 0.25 + r * 0.22 + Math.random() * 0.2,
                sway: Math.random() * 0.6 + 0.2,
                phase: Math.random() * Math.PI * 2,
                o: Math.random() * 0.45 + 0.45,
            };
        };

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            w = window.innerWidth;
            h = window.innerHeight;
            canvas.width = w * dpr;
            canvas.height = h * dpr;
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const count = Math.max(25, Math.min(90, Math.round((w * h) / 20000)));
            flakes = Array.from({ length: count }, () => makeFlake(true));
        };

        const draw = () => {
            ctx.clearRect(0, 0, w, h);
            // Цайвар дэвсгэр дээр цагаан цас харагдахгүй тул зөөлөн цэнхэр өнгөтэй болгоно
            const rgb = isDark ? '255,255,255' : '148,178,212';
            for (const f of flakes) {
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${rgb},${f.o})`;
                ctx.fill();
            }
        };

        const step = (t: number) => {
            for (const f of flakes) {
                f.y += f.vy;
                f.x += Math.sin(t / 1600 + f.phase) * f.sway * 0.5;
                if (f.y > h + 10) Object.assign(f, makeFlake(false));
                if (f.x > w + 10) f.x = -10;
                if (f.x < -10) f.x = w + 10;
            }
            draw();
            raf = requestAnimationFrame(step);
        };

        const themeObserver = new MutationObserver(() => {
            isDark = document.documentElement.classList.contains('dark');
            if (reduced) draw();
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        const onVisibility = () => {
            cancelAnimationFrame(raf);
            if (document.visibilityState === 'visible' && !reduced) raf = requestAnimationFrame(step);
        };

        resize();
        if (reduced) draw();
        else raf = requestAnimationFrame(step);

        window.addEventListener('resize', resize);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            cancelAnimationFrame(raf);
            themeObserver.disconnect();
            window.removeEventListener('resize', resize);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [reduced]);

    return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[60]" />;
}

/* ───────────────────── Өвлийн өвгөний чарга ───────────────────── */

const SLEIGH_SPEED = 115; // px/сек — гар утсан дээр ч, том дэлгэц дээр ч ижил хурдтай харагдана
const SLEIGH_GAP_MS = 1500; // дэлгэцээс гарсны дараа дахин орж ирэх хүртэлх завсар

/** Асаалттай үед чарга тасралтгүй давтан ниснэ: гармагц богино завсарын дараа дахин орж ирнэ. */
function SantaLoop() {
    const [round, setRound] = useState(0);
    const [visible, setVisible] = useState(true);
    const [vw, setVw] = useState(() => window.innerWidth);

    useEffect(() => {
        const onResize = () => setVw(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    useEffect(() => {
        if (visible) return;
        const t = window.setTimeout(() => {
            setRound((r) => r + 1);
            setVisible(true);
        }, SLEIGH_GAP_MS);
        return () => window.clearTimeout(t);
    }, [visible]);

    if (!visible) return null;

    const sleighW = vw < 640 ? 220 : 300;
    const duration = (vw + sleighW + 40) / SLEIGH_SPEED;

    return <SantaSleigh key={round} width={sleighW} duration={duration} onDone={() => setVisible(false)} />;
}

function SantaSleigh({ width, duration, onDone }: { width: number; duration: number; onDone: () => void }) {
    const height = Math.round((width * 130) / 320);
    return (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-20 z-[61] overflow-hidden md:top-24" style={{ height: height + 20 }}>
            <div
                className="hd-fly absolute top-0"
                style={{ animationDuration: `${duration}s`, ['--hd-w' as string]: `${width + 40}px` }}
                onAnimationEnd={(e) => {
                    if (e.target === e.currentTarget) onDone();
                }}
            >
                <div className="hd-bob">
                    <SleighSvg width={width} height={height} />
                </div>
            </div>
        </div>
    );
}

function Reindeer({ x, rudolph = false }: { x: number; rudolph?: boolean }) {
    const c = '#8A5532';
    return (
        <g>
            <ellipse cx={x + 30} cy={50} rx={18} ry={8} fill={c} />
            <path d={`M${x + 16} 47 L${x + 8} 34`} stroke={c} strokeWidth={6} strokeLinecap="round" />
            <ellipse cx={x + 5} cy={32} rx={7.5} ry={4.5} fill={c} />
            <path
                d={`M${x + 8} 28 l-2 -9 m1 4 l-5 -3 M${x + 11} 28 l3 -9 m-1 4 l5 -3`}
                stroke="#5E3A22"
                strokeWidth={1.8}
                strokeLinecap="round"
                fill="none"
            />
            <circle cx={x - 2} cy={32.5} r={2.3} fill={rudolph ? '#E53935' : '#3B2416'} />
            <circle cx={x + 6} cy={30.5} r={0.9} fill="#1E120A" />
            <path
                d={`M${x + 18} 55 L${x + 9} 63 M${x + 22} 56 L${x + 19} 66 M${x + 39} 56 L${x + 47} 64 M${x + 43} 55 L${x + 51} 61`}
                stroke={c}
                strokeWidth={3}
                strokeLinecap="round"
            />
            <path d={`M${x + 47} 47 l5 -3`} stroke="#F3E6D8" strokeWidth={3} strokeLinecap="round" />
        </g>
    );
}

function SleighSvg({ width, height }: { width: number; height: number }) {
    return (
        <svg width={width} height={height} viewBox="0 0 320 130" className="drop-shadow-lg">
            {/* жолоо */}
            <path d="M60 92 Q130 100 196 80" stroke="#D9A441" strokeWidth={1.6} fill="none" />
            <g transform="translate(0 36) scale(1.1)">
                <Reindeer x={12} rudolph />
                <Reindeer x={74} />
            </g>

            {/* бэлгийн уут, бэлгүүд */}
            <rect x={262} y={40} width={16} height={16} rx={2} fill="#2E7D32" transform="rotate(-10 270 48)" />
            <path d="M270 40 L270 56 M262 48 L278 48" stroke="#F5C542" strokeWidth={2.2} transform="rotate(-10 270 48)" />
            <rect x={281} y={34} width={14} height={20} rx={2} fill="#1E88E5" transform="rotate(8 288 44)" />
            <path d="M288 34 L288 54" stroke="#FFFFFF" strokeWidth={2.2} transform="rotate(8 288 44)" />
            <ellipse cx={282} cy={70} rx={22} ry={18} fill="#8B5A2B" />
            <path d="M266 58 Q282 50 298 58" stroke="#6B4320" strokeWidth={3} fill="none" />

            {/* Өвлийн өвгөн — бие */}
            <path d="M200 94 Q197 58 225 54 Q253 58 250 94 Z" fill="#D3162F" />
            <rect x={221} y={58} width={8} height={36} fill="#FFFFFF" />
            <rect x={201} y={76} width={48} height={7} fill="#2B2B2B" />
            <rect x={219} y={74.5} width={12} height={10} rx={1.5} fill="none" stroke="#F5C542" strokeWidth={2.2} />
            {/* жолоо барьсан гар */}
            <path d="M246 64 Q244 78 232 82" stroke="#D3162F" strokeWidth={7} strokeLinecap="round" fill="none" />
            <circle cx={230} cy={82} r={4.5} fill="#2E7D32" />

            {/* толгой */}
            <circle cx={225} cy={42} r={13} fill="#F6C9A8" />
            <path d="M210 42 Q209 63 225 70 Q241 63 240 42 Q234 51 225 51 Q216 51 210 42 Z" fill="#FFFFFF" stroke="#E3E3E3" strokeWidth={0.8} />
            <ellipse cx={219.5} cy={48.5} rx={5.5} ry={2.8} fill="#FFFFFF" stroke="#E3E3E3" strokeWidth={0.6} />
            <ellipse cx={230.5} cy={48.5} rx={5.5} ry={2.8} fill="#FFFFFF" stroke="#E3E3E3" strokeWidth={0.6} />
            <circle cx={225} cy={45} r={2.8} fill="#E8907A" />
            <path d="M217.5 39.5 q2.2 -2.4 4.4 0 M228.1 39.5 q2.2 -2.4 4.4 0" stroke="#2B1B12" strokeWidth={1.5} fill="none" strokeLinecap="round" />
            <circle cx={215.5} cy={44} r={2.6} fill="#F2A7A0" opacity={0.75} />
            <circle cx={234.5} cy={44} r={2.6} fill="#F2A7A0" opacity={0.75} />
            {/* малгай */}
            <path d="M211 33 Q213 12 231 12 Q246 13 254 28 Q247 26 241 31 Z" fill="#D3162F" />
            <circle cx={255} cy={29} r={5} fill="#FFFFFF" />
            <rect x={208.5} y={29} width={33} height={7.5} rx={3.75} fill="#FFFFFF" />

            {/* даллаж буй гар */}
            <g className="hd-wave" style={{ transformOrigin: '205px 64px' }}>
                <path d="M205 64 L190 46" stroke="#D3162F" strokeWidth={7} strokeLinecap="round" />
                <circle cx={190} cy={46} r={4.5} fill="#FFFFFF" />
                <circle cx={187} cy={41} r={5} fill="#2E7D32" />
            </g>

            {/* чарга */}
            <path d="M176 84 L300 84 Q306 84 305 90 L300 110 Q297 116 288 116 L196 116 Q176 116 172 98 Z" fill="#B3122B" />
            <path d="M180 89 L298 89" stroke="#F5C542" strokeWidth={2.5} />
            <path d="M206 103 q9 -8 18 0 q9 8 18 0 q9 -8 18 0 q9 8 18 0" stroke="#F5C542" strokeWidth={1.6} fill="none" />
            <path d="M200 116 L200 124 M282 116 L282 124" stroke="#D9A441" strokeWidth={3} />
            <path d="M160 124 L284 124 Q300 124 305 112" stroke="#E0B04A" strokeWidth={3.5} fill="none" strokeLinecap="round" />
            <path d="M160 124 Q149 124 152 114" stroke="#E0B04A" strokeWidth={3.5} fill="none" strokeLinecap="round" />

            {/* "Хо-хо-хо!" */}
            <g>
                <rect x={128} y={3} width={74} height={22} rx={11} fill="#FFFFFF" stroke="#F1D9DC" />
                <path d="M190 24 L203 33 L196 23 Z" fill="#FFFFFF" />
                <text x={165} y={18.5} textAnchor="middle" fontSize={11} fontWeight={700} fill="#C8102E" fontFamily="system-ui, sans-serif">
                    Хо-хо-хо! 🎄
                </text>
            </g>

            {/* оч */}
            <g className="hd-twinkle" fill="#F5C542">
                <circle cx={312} cy={96} r={2.2} />
                <circle cx={316} cy={78} r={1.6} />
                <circle cx={308} cy={62} r={1.3} />
            </g>
        </svg>
    );
}

/* ───────────────────────── Мэндчилгээ ───────────────────────── */

const CARD_W = 320;
const CARD_W_MOBILE = 240;
const SPARK_COLORS = ['#F5C542', '#FCE7A6', '#E53935', '#FFFFFF', '#E8C46A'];

/** Тоглоомноос оч цацарч, баннер тэр цэгээс томорч гарч ирнэ. */
function BurstBanner({
    origin,
    message,
    closing,
    onClose,
    onClosed,
}: {
    origin: Point;
    message: Message;
    closing: boolean;
    onClose: () => void;
    onClosed: () => void;
}) {
    const vw = window.innerWidth;
    const cardW = vw < 640 ? CARD_W_MOBILE : CARD_W; // GreetingCard-ийн w-60 / sm:w-80-тай таарна
    const left = Math.min(Math.max(origin.x - cardW / 2, 12), vw - cardW - 12);
    const top = origin.y + 22;
    const cardRef = useRef<HTMLDivElement>(null);

    // Гадна талд дарах эсвэл Esc дарахад хаагдана
    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Element | null;
            if (!target || cardRef.current?.contains(target) || target.closest('[data-hd-ornament]')) return;
            onClose();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKey);
        };
    }, [onClose]);

    return (
        <>
            {!closing && <SparkBurst at={origin} />}
            <div ref={cardRef} className="fixed z-[71]" style={{ left, top }}>
                <div
                    className={closing ? 'hd-unburst' : 'hd-burst'}
                    style={{ transformOrigin: `${origin.x - left}px ${origin.y - top}px` }}
                    onAnimationEnd={(e) => {
                        if (closing && e.target === e.currentTarget) onClosed();
                    }}
                >
                    <GreetingCard message={message} onClose={onClose} animate={false} />
                </div>
            </div>
        </>
    );
}

function SparkBurst({ at }: { at: Point }) {
    const count = 18;
    const sparks = Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 2) * 0.17;
        const dist = 38 + ((i * 17) % 34);
        return {
            dx: Math.cos(angle) * dist,
            dy: Math.sin(angle) * dist,
            color: SPARK_COLORS[i % SPARK_COLORS.length],
            star: i % 3 === 0,
            delay: (i % 4) * 25,
        };
    });

    return (
        <div aria-hidden className="pointer-events-none fixed z-[72]" style={{ left: at.x, top: at.y }}>
            <span className="hd-flash absolute size-10 rounded-full bg-[radial-gradient(circle,#FFF6D8_0%,rgba(245,197,66,.6)_40%,transparent_70%)]" />
            {sparks.map((s, i) => (
                <span
                    key={i}
                    className="hd-spark absolute leading-none"
                    style={
                        {
                            '--dx': `${s.dx}px`,
                            '--dy': `${s.dy}px`,
                            color: s.color,
                            animationDelay: `${s.delay}ms`,
                            fontSize: s.star ? 13 : undefined,
                            textShadow: '0 0 6px rgba(245,197,66,.9)',
                        } as CSSProperties
                    }
                >
                    {s.star ? '✦' : <span className="block size-1.5 rounded-full" style={{ background: s.color, boxShadow: `0 0 6px ${s.color}` }} />}
                </span>
            ))}
        </div>
    );
}

function GreetingCard({ message, onClose, animate = true }: { message: Message; onClose: () => void; animate?: boolean }) {
    return (
        <div className={`${animate ? 'hd-pop' : ''}relative mt-6 w-60 sm:mt-8 sm:w-80`}>
            {/* Дээд талын гацуурын мөчир, унжсан бөмбөлөг */}
            <PineBranch className="absolute -top-5 right-2 z-10 w-28 sm:-top-6 sm:w-44" />

            {/* Өвлийн өвгөн картын хүрээнээс цухуйна */}
            <div className="absolute -top-6 left-4 z-10 flex size-12 items-center justify-center rounded-full bg-white shadow-lg ring-[3px] ring-[#E8C46A] sm:-top-8 sm:left-5 sm:size-[72px] sm:ring-4">
                <SantaFace />
            </div>

            <div
                className="relative overflow-hidden rounded-2xl text-white shadow-[0_18px_40px_-12px_rgba(140,10,30,0.65)] sm:rounded-3xl"
                style={{
                    background:
                        'radial-gradient(circle at 12% 18%, rgba(255,255,255,.18) 0 1.5px, transparent 2px) 0 0/34px 34px,' +
                        'radial-gradient(circle at 70% 60%, rgba(255,255,255,.12) 0 1px, transparent 1.5px) 0 0/26px 26px,' +
                        'linear-gradient(150deg, #D3162F 0%, #A50E26 55%, #7A0A1C 100%)',
                }}
            >
                <button
                    type="button"
                    onClick={onClose}
                    className="absolute top-1.5 right-1.5 z-20 rounded-full p-1.5 text-white/70 transition hover:bg-white/15 hover:text-white sm:top-2.5 sm:right-2.5 sm:p-1"
                    aria-label="Мэндчилгээг хаах"
                >
                    <X className="size-4" />
                </button>

                <div className="px-4 pt-8 pb-7 sm:px-6 sm:pt-12 sm:pb-9">
                    <p className="text-[9px] font-semibold tracking-[0.3em] text-[#F3D58A] uppercase sm:text-[11px] sm:tracking-[0.35em]">
                        {message.kicker}
                    </p>
                    <p
                        className="-mt-1 bg-gradient-to-r from-[#FCE7A6] via-[#E8C46A] to-[#FCE7A6] bg-clip-text text-[24px] leading-tight text-transparent italic sm:text-[34px]"
                        style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
                    >
                        {message.title}
                    </p>
                    <div className="my-2 flex items-center gap-2 text-[#E8C46A] sm:my-3">
                        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#E8C46A]/70" />
                        <span className="hd-twinkle text-xs">✦</span>
                        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#E8C46A]/70" />
                    </div>
                    <p className="text-[13px] font-semibold sm:text-[15px]">{message.headline}</p>
                    <p className="mt-1 text-xs leading-relaxed text-white/85 sm:text-sm">{message.text}</p>
                </div>

                {/* Доод талын цасан овоо */}
                <svg viewBox="0 0 320 28" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-5 w-full sm:h-7">
                    <path d="M0 14 Q30 2 62 12 T128 10 T196 13 T262 8 T320 12 L320 28 L0 28 Z" fill="#FFFFFF" />
                    <path d="M0 20 Q40 12 90 19 T190 18 T320 18 L320 28 L0 28 Z" fill="#EAF2FB" />
                </svg>

                {/* Гялалзах одод */}
                <span className="hd-twinkle absolute top-8 right-16 text-[10px] text-[#F3D58A]">✦</span>
                <span className="hd-twinkle absolute top-24 right-7 text-[8px] text-white/80 [animation-delay:.4s]">✦</span>
            </div>
        </div>
    );
}

function PineBranch({ className = '' }: { className?: string }) {
    const needles = Array.from({ length: 18 }, (_, i) => i);
    return (
        <svg viewBox="0 0 180 70" className={className} aria-hidden>
            <path d="M4 14 Q90 4 176 16" stroke="#5B3A1E" strokeWidth={3} fill="none" strokeLinecap="round" />
            {needles.map((i) => {
                const x = 8 + i * 9.4;
                const y = 12 - Math.sin((i / 17) * Math.PI) * 5;
                return (
                    <g key={i} stroke={i % 2 ? '#2E7D32' : '#1B5E20'} strokeWidth={2.4} strokeLinecap="round">
                        <path d={`M${x} ${y} l-6 -8`} />
                        <path d={`M${x} ${y} l-6 8`} />
                        <path d={`M${x + 4} ${y} l-5 -9`} />
                        <path d={`M${x + 4} ${y} l-5 9`} />
                    </g>
                );
            })}
            {/* унжсан бөмбөлөг */}
            <line x1={48} y1={18} x2={48} y2={40} stroke="#C9A24A" strokeWidth={1} />
            <circle cx={48} cy={48} r={9} fill="#E8C46A" />
            <ellipse cx={45} cy={45} rx={2.5} ry={3.5} fill="#FFF6D8" opacity={0.7} />
            <line x1={120} y1={18} x2={120} y2={30} stroke="#C9A24A" strokeWidth={1} />
            <circle cx={120} cy={37} r={7} fill="#1E88E5" />
            <ellipse cx={118} cy={35} rx={2} ry={2.7} fill="#FFFFFF" opacity={0.6} />
            {/* жимс */}
            <circle cx={84} cy={16} r={3.2} fill="#E53935" />
            <circle cx={89} cy={19} r={3.2} fill="#C62828" />
            <circle cx={152} cy={18} r={2.8} fill="#E53935" />
        </svg>
    );
}

/* ───────────────────── Гирлянд, унжсан тоглоомууд ───────────────────── */

const BULB_COLORS = ['#F5C542', '#E53935', '#43A047', '#1E88E5', '#EC407A'];
type OrnamentKind = 'ball' | 'tooth' | 'star' | 'bell';
/** Тоглоом бүр MESSAGES-ийн ижил индекстэй мэндчилгээг гаргана. */
const ORNAMENT_KINDS: OrnamentKind[] = ['ball', 'tooth', 'star', 'bell'];

type Anchor = { left: number; top: number; width: number };

/** Хуудасны дээд хэсэгт байгаа үндсэн navbar (<header>)-ийг олно. Олдохгүй бол null. */
function findNavbar(): HTMLElement | null {
    const vw = window.innerWidth;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('header'))) {
        if (el.closest('[role="dialog"]')) continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.height < 140 && r.top < 60 && r.width >= vw * 0.45) return el;
    }
    return null;
}

/** Navbar-ын доод ирмэгийг дагана (scroll, resize, Inertia навигаци). */
function useNavbarAnchor(): Anchor {
    const [anchor, setAnchor] = useState<Anchor>(() => ({ left: 0, top: 0, width: window.innerWidth }));

    useEffect(() => {
        let raf = 0;
        const measure = () => {
            raf = 0;
            const el = findNavbar();
            const next = el
                ? (() => {
                      const r = el.getBoundingClientRect();
                      return { left: Math.round(r.left), top: Math.round(r.bottom), width: Math.round(r.width) };
                  })()
                : { left: 0, top: 0, width: window.innerWidth };
            setAnchor((prev) => (prev.left === next.left && prev.top === next.top && prev.width === next.width ? prev : next));
        };
        const schedule = () => {
            if (!raf) raf = requestAnimationFrame(measure);
        };

        measure();
        window.addEventListener('resize', schedule);
        window.addEventListener('scroll', schedule, true); // дотоод scroll container-уудыг ч барина
        // Хуудас солигдох, sidebar нээгдэж/хаагдах үед header өөрчлөгдөнө
        const timer = window.setInterval(schedule, 800);
        return () => {
            if (raf) cancelAnimationFrame(raf);
            window.removeEventListener('resize', schedule);
            window.removeEventListener('scroll', schedule, true);
            window.clearInterval(timer);
        };
    }, []);

    return anchor;
}

function Garland({ onPick }: { onPick: (idx: number, origin: Point) => void }) {
    const anchor = useNavbarAnchor();
    const w = anchor.width;

    const segTarget = w < 640 ? 140 : 200;
    const n = Math.max(2, Math.round(w / segTarget));
    const segW = w / n;
    const top = 0;
    const sag = 10;

    let d = `M0 ${top}`;
    const bulbs: { x: number; y: number; a: number }[] = [];
    const hooks: { x: number; y: number }[] = [];

    for (let i = 0; i < n; i++) {
        const x0 = i * segW;
        const x1 = x0 + segW;
        const cx = x0 + segW / 2;
        const cy = top + sag * 2;
        d += ` Q${cx} ${cy} ${x1} ${top}`;
        for (const t of [0.3, 0.7]) {
            const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1;
            const y = (1 - t) ** 2 * top + 2 * (1 - t) * t * cy + t ** 2 * top;
            const slope = (2 * (1 - t) * (cy - top) + 2 * t * (top - cy)) / (2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx));
            bulbs.push({ x, y, a: (Math.atan(slope) * 180) / Math.PI });
        }
    }

    // 4 тоглоомыг жигд тараана; Q муруйн хяналтын цэг голдоо байгаа тул x нь t-тэй шугаман хамааралтай
    for (let j = 0; j < ORNAMENT_KINDS.length; j++) {
        const x = ((j + 0.5) * w) / ORNAMENT_KINDS.length;
        const t = (x % segW) / segW;
        hooks.push({ x, y: top + 4 * sag * t * (1 - t) });
    }

    return (
        <div aria-hidden className="pointer-events-none fixed z-[62] h-0" style={{ left: anchor.left, top: anchor.top - 1, width: w }}>
            <svg width={w} height={30} className="absolute top-0 left-0 overflow-visible">
                <defs>
                    <filter id="hd-glow" x="-100%" y="-100%" width="300%" height="300%">
                        <feGaussianBlur stdDeviation="1.6" result="b" />
                        <feMerge>
                            <feMergeNode in="b" />
                            <feMergeNode in="SourceGraphic" />
                        </feMerge>
                    </filter>
                </defs>
                {/* Нимгэн алтлаг утас */}
                <path d={d} stroke="#C9A24A" strokeOpacity={0.55} strokeWidth={1} fill="none" />
                {bulbs.map((b, i) => (
                    <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.a})`}>
                        <rect x={-1.2} y={0} width={2.4} height={2} rx={0.5} fill="#B8913A" />
                        <ellipse
                            className="hd-blink"
                            style={{ animationDelay: `${(i % 5) * 0.35}s` }}
                            cx={0}
                            cy={4.6}
                            rx={1.9}
                            ry={2.8}
                            fill={BULB_COLORS[i % BULB_COLORS.length]}
                            filter="url(#hd-glow)"
                        />
                    </g>
                ))}
            </svg>

            {hooks.map((h, k) => (
                <HangingOrnament
                    key={k}
                    index={k}
                    x={h.x}
                    y={h.y}
                    length={[6, 14, 4, 10][k]}
                    kind={ORNAMENT_KINDS[k]}
                    delay={(k * 0.7) % 2.5}
                    onPick={(origin) => onPick(k, origin)}
                />
            ))}
        </div>
    );
}

function HangingOrnament({
    index,
    x,
    y,
    length,
    kind,
    delay,
    onPick,
}: {
    index: number;
    x: number;
    y: number;
    length: number;
    kind: OrnamentKind;
    delay: number;
    onPick: (origin: Point) => void;
}) {
    const [jingle, setJingle] = useState(false);

    return (
        <div
            className={jingle ? 'hd-jingle absolute' : 'hd-swing absolute'}
            style={{ left: x, top: y, transformOrigin: 'top center', animationDelay: jingle ? '0s' : `${delay}s` }}
            onAnimationEnd={() => setJingle(false)}
        >
            <div className="flex -translate-x-1/2 flex-col items-center">
                <div className="w-px bg-[#C9A24A]" style={{ height: length }} />
                <button
                    type="button"
                    tabIndex={-1}
                    data-hd-ornament={index}
                    onClick={(e) => {
                        setJingle(true);
                        onPick(centerOf(e.currentTarget));
                    }}
                    title="Дарж мэндчилгээ аваарай 🎁"
                    className="pointer-events-auto -mt-px origin-top scale-[0.85] cursor-pointer touch-manipulation drop-shadow-md transition-transform outline-none hover:scale-100 focus:outline-none"
                >
                    {kind === 'ball' && <BallOrnament color="#D3162F" />}
                    {kind === 'tooth' && <ToothOrnament />}
                    {kind === 'star' && <StarOrnament />}
                    {kind === 'bell' && <BellOrnament />}
                </button>
            </div>
        </div>
    );
}

function OrnamentCap() {
    return (
        <>
            <circle cx={15} cy={2.5} r={2} fill="none" stroke="#C9A24A" strokeWidth={1.2} />
            <rect x={10.5} y={4} width={9} height={5} rx={1.2} fill="#D9B45A" />
            <rect x={10.5} y={6} width={9} height={1} fill="#B8913A" />
        </>
    );
}

function BallOrnament({ color }: { color: string }) {
    const id = useId();
    return (
        <svg width={30} height={38} viewBox="0 0 30 38">
            <defs>
                <radialGradient id={id} cx="35%" cy="35%" r="70%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.55} />
                    <stop offset="35%" stopColor={color} />
                    <stop offset="100%" stopColor={color} stopOpacity={0.75} />
                </radialGradient>
            </defs>
            <OrnamentCap />
            <circle cx={15} cy={23} r={13} fill={`url(#${id})`} />
            <circle cx={15} cy={23} r={13} fill="none" stroke="#000" strokeOpacity={0.12} />
            <path d="M3 21 Q9 17 15 21 T27 21" stroke="#F3D58A" strokeWidth={1.6} fill="none" />
            <path d="M3.5 26 Q9 22 15 26 T26.5 26" stroke="#F3D58A" strokeWidth={1} fill="none" opacity={0.8} />
            <circle cx={9} cy={23.6} r={0.9} fill="#FFF6D8" />
            <circle cx={21} cy={23.6} r={0.9} fill="#FFF6D8" />
        </svg>
    );
}

function ToothOrnament() {
    return (
        <svg width={30} height={40} viewBox="0 0 30 40">
            <OrnamentCap />
            <path
                d="M8 10 C3.5 10 2.5 15.5 3.5 19.5 C4.5 23.5 6.5 25 7.5 29.5 C8.4 33.5 9.5 37 11.6 37 C13.8 37 13.8 31 15 29 C16.2 31 16.2 37 18.4 37 C20.5 37 21.6 33.5 22.5 29.5 C23.5 25 25.5 23.5 26.5 19.5 C27.5 15.5 26.5 10 22 10 C19 10 18 12 15 12 C12 12 11 10 8 10 Z"
                fill="#FFFFFF"
                stroke="#B9CCE0"
                strokeWidth={1}
            />
            <ellipse cx={8.5} cy={15.5} rx={2} ry={3} fill="#E3EEF9" />
            <circle cx={11.5} cy={19} r={1.1} fill="#2B2B2B" />
            <circle cx={18.5} cy={19} r={1.1} fill="#2B2B2B" />
            <path d="M12.5 22 Q15 24.5 17.5 22" stroke="#2B2B2B" strokeWidth={1} fill="none" strokeLinecap="round" />
            <circle cx={9.5} cy={21.5} r={1.3} fill="#F8A5B5" opacity={0.7} />
            <circle cx={20.5} cy={21.5} r={1.3} fill="#F8A5B5" opacity={0.7} />
            {/* жижиг улаан бант */}
            <path d="M15 11 l-4 -2.5 v5 Z M15 11 l4 -2.5 v5 Z" fill="#D3162F" />
            <circle cx={15} cy={11} r={1.4} fill="#A50E26" />
        </svg>
    );
}

function StarOrnament() {
    return (
        <svg width={32} height={36} viewBox="0 0 32 36">
            <circle cx={16} cy={2.5} r={2} fill="none" stroke="#C9A24A" strokeWidth={1.2} />
            <path
                d="M16 4.5 L19.6 13.2 L29 13.9 L21.8 20 L24.1 29.2 L16 24.2 L7.9 29.2 L10.2 20 L3 13.9 L12.4 13.2 Z"
                fill="#F5C542"
                stroke="#D49A1C"
                strokeWidth={1}
                strokeLinejoin="round"
            />
            <path d="M16 8 L18 13.6 L16 21.5 L14 13.6 Z" fill="#FFF3C4" opacity={0.7} />
        </svg>
    );
}

function BellOrnament() {
    return (
        <svg width={30} height={36} viewBox="0 0 30 36">
            <circle cx={15} cy={2.5} r={2} fill="none" stroke="#C9A24A" strokeWidth={1.2} />
            <path d="M15 5 C8.5 5 7 11 7 17 C7 22 5 25 3.5 27 L26.5 27 C25 25 23 22 23 17 C23 11 21.5 5 15 5 Z" fill="#E8C46A" stroke="#C9A24A" />
            <path d="M10 10 C9 13 9 18 9.5 22" stroke="#FFF3C4" strokeWidth={1.6} fill="none" strokeLinecap="round" opacity={0.8} />
            <circle cx={15} cy={30} r={3} fill="#C9A24A" />
            <path d="M8 6.5 q-4 -3 -6 0 q2 3 6 0 M22 6.5 q4 -3 6 0 q-2 3 -6 0" fill="#D3162F" />
        </svg>
    );
}

function SantaFace() {
    return (
        <svg viewBox="0 0 64 64" className="size-9 sm:size-12">
            <path d="M14 28 C16 12 30 5 44 9 C51 11 56 17 54 24 L14 28 Z" fill="#C8102E" />
            <circle cx={33} cy={37} r={11.5} fill="#F6C9A8" />
            <path d="M19 37 C19 53 27 61 33 61 C39 61 47 53 47 37 C43 43 38 45 33 45 C28 45 23 43 19 37 Z" fill="#FFFFFF" stroke="#EDEDED" />
            <ellipse cx={29} cy={43} rx={5} ry={2.6} fill="#FFFFFF" stroke="#EDEDED" strokeWidth={0.6} />
            <ellipse cx={37} cy={43} rx={5} ry={2.6} fill="#FFFFFF" stroke="#EDEDED" strokeWidth={0.6} />
            <circle cx={33} cy={40} r={2.3} fill="#E8907A" />
            <circle cx={28.5} cy={35} r={1.4} fill="#2B1B12" />
            <circle cx={37.5} cy={35} r={1.4} fill="#2B1B12" />
            <circle cx={25.5} cy={39} r={2} fill="#F2A7A0" opacity={0.7} />
            <circle cx={40.5} cy={39} r={2} fill="#F2A7A0" opacity={0.7} />
            <rect x={12} y={25} width={42} height={7.5} rx={3.75} fill="#FFFFFF" stroke="#EDEDED" />
            <circle cx={55} cy={23} r={4.5} fill="#FFFFFF" stroke="#EDEDED" />
        </svg>
    );
}

/* ───────────────────────── Жижиг туслахууд ───────────────────────── */

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
    return (
        <label className="hover:bg-muted flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 text-sm">
            <span>{label}</span>
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => onChange(!checked)}
                className={`relative h-5 w-9 rounded-full transition-colors ${checked ? 'bg-[#C8102E]' : 'bg-muted-foreground/30'}`}
            >
                <span
                    className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`}
                />
            </button>
        </label>
    );
}

const KEYFRAMES = `
@keyframes hd-fly { from { transform: translateX(100vw); } to { transform: translateX(calc(-1 * var(--hd-w, 360px))); } }
@keyframes hd-bob { 0%,100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(14px) rotate(2deg); } }
@keyframes hd-wave { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(-22deg); } }
@keyframes hd-twinkle { 0%,100% { opacity: .2; } 50% { opacity: 1; } }
@keyframes hd-pop { from { opacity: 0; transform: translateY(8px) scale(.97); } to { opacity: 1; transform: none; } }
.hd-fly { animation: hd-fly 14s linear forwards; }
.hd-bob { animation: hd-bob 2.4s ease-in-out infinite; }
.hd-wave { animation: hd-wave .9s ease-in-out infinite; }
.hd-twinkle { animation: hd-twinkle .8s ease-in-out infinite; }
.hd-pop { animation: hd-pop .35s ease-out; }
@keyframes hd-swing { 0%,100% { transform: rotate(-5deg); } 50% { transform: rotate(5deg); } }
@keyframes hd-jingle { 0% { transform: rotate(0); } 15% { transform: rotate(24deg); } 35% { transform: rotate(-18deg); } 55% { transform: rotate(11deg); } 75% { transform: rotate(-5deg); } 100% { transform: rotate(0); } }
@keyframes hd-blink { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes hd-burst { 0% { opacity: 0; transform: scale(.05); } 55% { opacity: 1; transform: scale(1.04); } 78% { transform: scale(.985); } 100% { opacity: 1; transform: scale(1); } }
@keyframes hd-spark { 0% { opacity: 1; transform: translate(-50%,-50%) scale(.3); } 70% { opacity: 1; } 100% { opacity: 0; transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy) + 10px)) scale(1); } }
@keyframes hd-flash { 0% { opacity: .9; transform: translate(-50%,-50%) scale(.2); } 100% { opacity: 0; transform: translate(-50%,-50%) scale(2.6); } }
.hd-burst { animation: hd-burst .6s cubic-bezier(.2,.8,.25,1) both; }
@keyframes hd-unburst { 0% { opacity: 1; transform: scale(1); } 25% { opacity: 1; transform: scale(1.03); } 100% { opacity: 0; transform: scale(.04); } }
.hd-unburst { animation: hd-unburst .38s cubic-bezier(.5,0,.75,0) forwards; pointer-events: none; }
.hd-spark { opacity: 0; animation: hd-spark .85s ease-out forwards; }
.hd-flash { opacity: 0; animation: hd-flash .5s ease-out forwards; }
.hd-swing { animation: hd-swing 3.2s ease-in-out infinite; }
.hd-jingle { animation: hd-jingle 1.6s ease-out; }
.hd-blink { animation: hd-blink 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .hd-swing, .hd-blink, .hd-twinkle, .hd-bob, .hd-wave { animation: none; } }
`;
