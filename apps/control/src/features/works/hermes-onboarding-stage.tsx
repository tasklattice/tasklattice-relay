import { useEffect, useId, useMemo, useRef, useState } from "react";
import { animate, createScope, stagger, svg } from "animejs";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";

const hermesPlatform = getAgentPlatformPresentation("hermes");

// Smooth lemniscate (infinity ribbon) centered in a 440x176 viewBox.
const ORBIT_PATH =
  "M 58 88 C 58 24, 168 24, 220 88 C 272 152, 382 152, 382 88 C 382 24, 272 24, 220 88 C 168 152, 58 152, 58 88 Z";

const PHRASES_ZH_CN = [
  "我能吞下玻璃而不伤身体。其实只是在帮你唤醒专属助手……",
  "正在给你的数字分身泡一杯绝不会洒的咖啡……",
  "别眨眼，你的专属 Hermes 正在系鞋带……",
  "正在把散落的灵感按顺手的方式排好队……",
  "如果它开始默默背诵圆周率，说明马上就好了……",
  "正在擦亮每一颗像素，顺便把枯燥日志藏起来……",
] as const;

const PHRASES_ZH_TW = [
  "我能吞下玻璃而不傷身體。其實只是在幫你喚醒專屬助手……",
  "正在給你的數位分身泡一杯絕不會灑的咖啡……",
  "別眨眼，你的專屬 Hermes 正在繫鞋帶……",
  "正在把散落的靈感按順手的方式排好隊……",
  "如果它開始默默背誦圓周率，說明馬上就好了……",
  "正在擦亮每一顆像素，順便把枯燥日誌藏起來……",
] as const;

const PHRASES_EN = [
  "I can eat glass and it doesn't hurt me. Also waking up your Hermes…",
  "Brewing a strictly spill-proof coffee for your workspace…",
  "Don't blink—your assistant is just tying its shoelaces…",
  "Folding a fresh stack of thoughts into neat little squares…",
  "If it starts humming digits of pi, we're almost ready…",
  "Polishing every pixel and hiding all the boring boot logs…",
] as const;

function pickPhrases(language: string): readonly string[] {
  const lower = language.toLowerCase();
  if (lower.startsWith("zh-tw") || lower.startsWith("zh-hk") || lower.startsWith("zh-hant")) {
    return PHRASES_ZH_TW;
  }
  if (lower.startsWith("zh")) {
    return PHRASES_ZH_CN;
  }
  return PHRASES_EN;
}

export function HermesOnboardingStage({
  subtitle,
}: {
  subtitle?: string | undefined;
}) {
  const { i18n } = useTranslation("workPortal");
  const uid = useId().replace(/:/g, "");
  const gradId = `hermes-orbit-grad-${uid}`;
  const glowId = `hermes-orbit-glow-${uid}`;

  const phrases = useMemo(
    () => pickPhrases(i18n.resolvedLanguage ?? i18n.language ?? "en-US"),
    [i18n.language, i18n.resolvedLanguage],
  );
  const isZh = (i18n.resolvedLanguage ?? i18n.language ?? "").toLowerCase().startsWith("zh");

  const [phraseIndex, setPhraseIndex] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const trailRef = useRef<SVGPathElement>(null);
  const gliderRef = useRef<SVGGElement>(null);
  const sparkARef = useRef<SVGCircleElement>(null);
  const sparkBRef = useRef<SVGCircleElement>(null);
  const phraseContainerRef = useRef<HTMLParagraphElement>(null);

  const activePhrase = phrases[phraseIndex % phrases.length]!;
  const chars = useMemo(() => Array.from(activePhrase), [activePhrase]);

  // Continuous SVG motion path + luminous drawable ribbon driven by Anime.js.
  useEffect(() => {
    const root = stageRef.current;
    const pathEl = pathRef.current;
    const trailEl = trailRef.current;
    const gliderEl = gliderRef.current;
    if (!root || !pathEl || !trailEl || !gliderEl) return;

    const reducedMotion =
      typeof window !== "undefined"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    const scope = createScope({ root }).add(() => {
      const primaryMotion = svg.createMotionPath(pathEl);
      animate(gliderEl, {
        ...primaryMotion,
        duration: 5_200,
        ease: "linear",
        loop: true,
      });

      if (sparkARef.current) {
        const trailMotionA = svg.createMotionPath(pathEl, -22);
        animate(sparkARef.current, {
          translateX: trailMotionA.translateX,
          translateY: trailMotionA.translateY,
          opacity: [0.25, 0.75, 0.25],
          duration: 5_200,
          ease: "linear",
          loop: true,
        });
      }

      if (sparkBRef.current) {
        const trailMotionB = svg.createMotionPath(pathEl, -46);
        animate(sparkBRef.current, {
          translateX: trailMotionB.translateX,
          translateY: trailMotionB.translateY,
          opacity: [0.12, 0.45, 0.12],
          duration: 5_200,
          ease: "linear",
          loop: true,
        });
      }

      const [drawable] = svg.createDrawable(trailEl);
      if (drawable) {
        animate(drawable, {
          draw: ["0 0.18", "0.82 1"],
          duration: 2_600,
          ease: "inOutSine",
          loop: true,
          alternate: true,
        });
      }
    });

    return () => {
      scope.revert();
    };
  }, []);

  // Kinetic character-by-character phrase entrance & smooth cycle.
  useEffect(() => {
    const container = phraseContainerRef.current;
    const reducedMotion =
      typeof window !== "undefined"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let cancelled = false;
    let enterAnim: ReturnType<typeof animate> | null = null;
    let exitAnim: ReturnType<typeof animate> | null = null;

    if (container && !reducedMotion) {
      const charNodes = container.querySelectorAll<HTMLSpanElement>("[data-char]");
      if (charNodes.length > 0) {
        enterAnim = animate(charNodes, {
          opacity: [0, 1],
          translateY: [12, 0],
          scale: [0.92, 1],
          duration: 460,
          delay: stagger(24),
          ease: "outBack(1.35)",
        });
      }
    }

    const holdTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (container && !reducedMotion) {
        const charNodes = container.querySelectorAll<HTMLSpanElement>("[data-char]");
        if (charNodes.length > 0) {
          exitAnim = animate(charNodes, {
            opacity: [1, 0],
            translateY: [0, -8],
            duration: 240,
            delay: stagger(10),
            ease: "inQuad",
            onComplete: () => {
              if (!cancelled) {
                setPhraseIndex((prev) => (prev + 1) % phrases.length);
              }
            },
          });
          return;
        }
      }
      setPhraseIndex((prev) => (prev + 1) % phrases.length);
    }, 3_800);

    return () => {
      cancelled = true;
      window.clearTimeout(holdTimer);
      enterAnim?.pause();
      exitAnim?.pause();
    };
  }, [phraseIndex, phrases.length]);

  const calmCaption =
    subtitle
    ?? (isZh
      ? "正在为你准备专属工作空间 · 通常只需 20–30 秒"
      : "Preparing your personal workspace · usually takes 20–30 seconds");

  return (
    <div
      ref={stageRef}
      role="status"
      aria-live="polite"
      className="mx-auto flex w-full max-w-xl flex-col items-center px-6 py-4 text-center"
    >
      {/* Orbital SVG Motion Path Stage */}
      <div className="relative flex w-full max-w-[440px] items-center justify-center">
        <svg
          viewBox="0 0 440 176"
          className="h-auto w-full overflow-visible text-foreground"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.15" />
              <stop offset="50%" stopColor="var(--primary)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.25" />
            </linearGradient>
            <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle base lattice track */}
          <path
            ref={pathRef}
            d={ORBIT_PATH}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.12"
            strokeWidth="1.5"
            strokeDasharray="4 6"
          />

          {/* Luminous drawable comet ribbon */}
          <path
            ref={trailRef}
            d={ORBIT_PATH}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="2.25"
            strokeLinecap="round"
          />

          {/* Subtle anchor dots */}
          <circle cx="58" cy="88" r="2.5" fill="currentColor" fillOpacity="0.18" />
          <circle cx="220" cy="88" r="2.5" fill="currentColor" fillOpacity="0.18" />
          <circle cx="382" cy="88" r="2.5" fill="currentColor" fillOpacity="0.18" />

          {/* Trailing spark satellites */}
          <circle
            ref={sparkBRef}
            cx="0"
            cy="0"
            r="2.5"
            fill="var(--primary)"
            fillOpacity="0.3"
          />
          <circle
            ref={sparkARef}
            cx="0"
            cy="0"
            r="3.5"
            fill="var(--primary)"
            fillOpacity="0.65"
          />

          {/* Primary motion-path glider */}
          <g ref={gliderRef} filter={`url(#${glowId})`}>
            <circle cx="0" cy="0" r="9" fill="var(--primary)" fillOpacity="0.16" />
            <path
              d="M -6 -4.5 L 8 0 L -6 4.5 L -3 0 Z"
              fill="var(--primary)"
            />
          </g>
        </svg>

        {/* Centered calm Hermes emblem */}
        <div className="pointer-events-none absolute grid size-11 place-items-center rounded-2xl border border-border/80 bg-card/90 shadow-sm backdrop-blur-xs">
          <AgentPlatformIcon
            platform={hermesPlatform}
            className="size-9 rounded-xl bg-transparent shadow-none"
            imageClassName="size-6"
          />
        </div>
      </div>

      {/* Playful kinetic text */}
      <div className="mt-5 flex min-h-[3.75rem] items-center justify-center">
        <p
          key={phraseIndex}
          ref={phraseContainerRef}
          aria-label={activePhrase}
          className="max-w-lg text-balance text-base font-medium leading-relaxed tracking-[-0.01em] text-foreground sm:text-lg"
        >
          {chars.map((char, idx) => (
            <span
              key={`${phraseIndex}-${idx}`}
              data-char=""
              className="inline-block will-change-transform"
            >
              {char === " " ? "\u00A0" : char}
            </span>
          ))}
        </p>
      </div>

      {/* Whisper-quiet liveness cue (no technical jargon) */}
      <div className="mt-4 flex flex-col items-center gap-2.5">
        <div className="h-1 w-32 overflow-hidden rounded-full bg-muted/80">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary/70" />
        </div>
        <p className="text-xs text-muted-foreground">{calmCaption}</p>
      </div>
    </div>
  );
}
