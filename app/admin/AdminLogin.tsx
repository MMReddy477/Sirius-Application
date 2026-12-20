"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Apple, ArrowLeft, Building2, Check, CircleDot, Eye, EyeOff, Gamepad2, LoaderCircle, LockKeyhole, Mail, Music2, ShieldCheck, X } from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import styles from "./admin-login.module.css";
import ValidatedForm from "./ValidatedForm";

// Form-helper extensions can add fdprocessedid before React hydrates. Tolerate
// attribute changes only on native controls; keep the rest of the tree checked.
const formControlCompatibility = { suppressHydrationWarning: true } as const;
// This inert backdrop is decorative. It uses the public dashboard only and
// mounts in the browser so its controls never participate in login hydration.
const CommunityBackdrop = dynamic(() => import("../CommunityDashboard"), { ssr: false });

export type LoginResult = "success" | "invalid" | "error";
export type LoginStyle = "dark" | "green" | "wave" | "combined";

type Props = {
  variant?: LoginStyle;
  email: string;
  onEmailChange: (value: string) => void;
  rememberMe: boolean;
  onRememberChange: (value: boolean) => void;
  signingIn: boolean;
  unavailable: boolean;
  notice: string;
  onClearNotice: () => void;
  help: string;
  onResetHelp: () => void;
  sendingResetEmail: boolean;
  recoveryMode: boolean;
  passwordUpdating: boolean;
  onPasswordUpdate: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<LoginResult>;
};

export default function AdminLogin(props: Props) {
  const router = useRouter();
  const { language, setLanguage, t } = useLanguage();
  const [showPassword, setShowPassword] = useState(false);
  const [drop, setDrop] = useState({ sequence: 0, count: 0 });
  const [ready, setReady] = useState(false);
  const [chase, setChase] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchMoved = useRef(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const pageRef = useRef<HTMLElement>(null);
  const variant = props.variant ?? "combined";
  const green = variant === "green";
  const wave = variant === "wave";
  const combined = variant === "combined";
  const playful = green || combined;
  const intro = wave || combined;
  const waveColors = combined
    ? ["#d6dc99", "#a0dfac", "#55d9b1", "#1a9f7b", "#075443"]
    : ["#d79bf6", "#a490fb", "#69c4fa", "#4548ec", "#151570"];
  useEffect(() => {
    if (drop.sequence > 0) passwordRef.current?.focus();
  }, [drop.sequence]);
  useEffect(() => {
    if (combined) formRef.current?.querySelector<HTMLInputElement>('input[name="email"]')?.focus({ preventScroll: true });
  }, [combined]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    if (props.recoveryMode) {
      await props.onPasswordUpdate(event);
      return;
    }
    const count = Math.min(passwordRef.current?.value.length ?? 0, 24);
    const result = await props.onSubmit(event);
    if (result === "invalid") {
      setReady(false);
      setDrop(previous => ({ sequence: previous.sequence + 1, count }));
      if (passwordRef.current) {
        passwordRef.current.value = "";
      }
    }
  }

  return (
    <div className={combined ? styles.scene : undefined}>
      {combined && <div className={styles.communityBackdrop} data-testid="community-login-backdrop" aria-hidden="true" inert><CommunityBackdrop onLogin={() => {}} /></div>}
    <main ref={pageRef} className={`${styles.page} ${green ? styles.green : wave ? styles.wave : combined ? styles.combined : ""}`} lang={language} role={combined ? "dialog" : undefined} aria-modal={combined ? true : undefined} aria-labelledby={combined ? "login-heading" : undefined} onKeyDown={event => {
      if (!combined) return;
      if (event.key === "Escape") {
        event.preventDefault();
        router.push("/");
      }
      if (event.key !== "Tab") return;
      const controls = Array.from(pageRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled)') ?? []).filter(control => control.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      {wave && <div className={styles.splash} data-testid="login-intro" aria-hidden="true"><span><Building2 size={30} />Sirius</span></div>}
      <div className={styles.backdrop} aria-hidden="true">
        <div className={styles.ghostHeading} />
        <div className={styles.ghostChart}>
          <svg viewBox="0 0 1000 240" preserveAspectRatio="none"><path d="M0 220H110V194H260V163H420V142H580V118H710V78H850V28H1000V240H0Z" /></svg>
        </div>
        <div className={styles.ghostRows}>{Array.from({ length: 5 }, (_, index) => <div key={index}><i /><i /></div>)}</div>
      </div>
      <header className={styles.topbar}>
        <Link className={styles.backTop} href="/"><ArrowLeft size={15} aria-hidden="true" />{t("Back to public page")}</Link>
        <Link className={styles.brand} href="/" aria-label="My Abode The Sirius">
          <span><Building2 size={20} aria-hidden="true" /></span>
          <div>MY ABODE<strong>THE SIRIUS</strong></div>
        </Link>
        <button {...formControlCompatibility} className={styles.language} type="button" onClick={() => setLanguage(language === "en" ? "te" : "en")} aria-label={language === "en" ? "Switch to Telugu" : "Switch to English"}>
          {language === "en" ? "తెలుగు" : "English"}
        </button>
      </header>

      <div className={styles.center}>
        {green && <div className={styles.greenTitle}><span>{t("MY ABODE THE SIRIUS")}</span><h2>{t("Catch the")}<strong>{t("Button")}</strong></h2></div>}
        <section className={styles.card} aria-labelledby="login-heading">
          {combined && <button {...formControlCompatibility} className={styles.close} type="button" aria-label={t("Close login")} onClick={() => router.push("/")}><X size={18} aria-hidden="true" /></button>}
          {intro && <div className={styles.waveHero}>
            <svg className={styles.waves} viewBox="0 0 400 290" preserveAspectRatio="none" aria-hidden="true">
              <path fill={waveColors[0]} d="M0 0H400V145C255 93 185 270 0 195Z" />
              <path fill={waveColors[1]} d="M0 0H400V120C260 65 180 246 0 173Z" />
              <path fill={waveColors[2]} d="M0 0H400V93C260 40 180 218 0 149Z" />
              <path fill={waveColors[3]} d="M0 0H400V65C260 17 180 191 0 126Z" />
              <path fill={waveColors[4]} d="M0 0H400V40C260 -9 180 164 0 101Z" />
            </svg>
            <div className={styles.waveBrand}>{combined ? <><ShieldCheck size={17} aria-hidden="true" /><span>{t("Your community, connected.")}</span></> : <><Building2 size={23} aria-hidden="true" /> Sirius</>}</div>
            <h2>{t("Welcome Back")}</h2><p>{t("Pick up right where you left off.")}</p>
          </div>}
          {green && <div className={styles.novaBrand}><CircleDot size={15} /><span>SIRIUS</span></div>}
          <header className={styles.heading}>
            <span className={styles.mark}><Building2 size={23} aria-hidden="true" /></span>
            <div><h1 id="login-heading">{t(props.recoveryMode ? "Set a new password" : green ? "Welcome back" : "Admin Login")}</h1><p>{t(props.recoveryMode ? "Choose a new password for your Admin account." : "Sign in to manage society operations")}</p></div>
          </header>
          <ValidatedForm ref={formRef} className={styles.form} onSubmit={submit} onInput={() => {
            const password = passwordRef.current?.value ?? "";
            const formIsReady = props.recoveryMode
              ? password.length >= 8 && password === (formRef.current?.querySelector<HTMLInputElement>('[name="confirmPassword"]')?.value ?? "")
              : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formRef.current?.querySelector<HTMLInputElement>('[name="email"]')?.value ?? "") && Boolean(password);
            setReady(formIsReady);
            if (formIsReady) setChase(0);
            props.onClearNotice();
          }} aria-busy={props.signingIn}>
            {!props.recoveryMode && <div className={styles.field}>
              <label htmlFor="admin-email">{t("Email address")}</label>
              <div className={styles.emailWrap}>
                {(playful || wave) && <Mail size={15} aria-hidden="true" />}
                <input {...formControlCompatibility} id="admin-email" name="email" type="email" placeholder={t("Admin email address")} autoComplete="username" autoCapitalize="none" spellCheck={false} value={props.email} onChange={event => props.onEmailChange(event.target.value)} disabled={props.signingIn} required />
                {playful && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(props.email) && <Check className={styles.valid} size={15} aria-hidden="true" />}
              </div>
            </div>}
            <div className={styles.field}>
              <div className={styles.passwordLabel}>
                <label htmlFor={props.recoveryMode ? "new-password" : "admin-password"}>{t(props.recoveryMode ? "New password" : "Password")}</label>
                {!props.recoveryMode && <button {...formControlCompatibility} className={styles.resetButton} type="button" onClick={() => void props.onResetHelp()} disabled={props.sendingResetEmail}>
                  {props.sendingResetEmail
                    ? <LoaderCircle className={styles.spinner} size={14} aria-hidden="true" />
                    : <Mail size={14} aria-hidden="true" />}
                  {t(props.sendingResetEmail ? "Sending reset link…" : "Forgot password?")}
                </button>}
              </div>
              <div className={`${styles.password} ${props.signingIn ? styles.pending : ""}`}>
                {(playful || wave) && <LockKeyhole className={styles.lock} size={15} aria-hidden="true" />}
                <input {...formControlCompatibility} ref={passwordRef} id={props.recoveryMode ? "new-password" : "admin-password"} name={props.recoveryMode ? "newPassword" : "password"} type={showPassword ? "text" : "password"} placeholder={t(props.recoveryMode ? "New password" : "Password")} autoComplete={props.recoveryMode ? "new-password" : "current-password"} minLength={props.recoveryMode ? 8 : undefined} disabled={props.signingIn || props.passwordUpdating} aria-invalid={props.notice && drop.sequence > 0 ? true : undefined} aria-describedby={props.notice ? "login-notice" : undefined} required />
                <button {...formControlCompatibility} className={styles.eye} type="button" aria-label={t(showPassword ? "Hide password" : "Show password")} onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? <Eye size={17} /> : <EyeOff size={17} />}
                </button>
                {drop.count > 0 && <div key={drop.sequence} className={styles.dots} data-testid="password-drops" aria-hidden="true" onAnimationEnd={event => { if (event.target === event.currentTarget.lastElementChild) setDrop(previous => ({ ...previous, count: 0 })); }}>
                  {Array.from({ length: drop.count }, (_, index) => <i key={index} style={{ "--index": index, "--drift": `${(index % 2 ? 1 : -1) * (16 + index * 3)}px`, "--bounce": `${38 + (index % 4) * 10}px` } as CSSProperties} />)}
                </div>}
              </div>
            </div>
            {props.recoveryMode && <div className={styles.field}>
              <label htmlFor="confirm-new-password">{t("Confirm new password")}</label>
              <div className={styles.password}>
                {(playful || wave) && <LockKeyhole className={styles.lock} size={15} aria-hidden="true" />}
                <input {...formControlCompatibility} id="confirm-new-password" name="confirmPassword" type={showPassword ? "text" : "password"} placeholder={t("Confirm new password")} autoComplete="new-password" minLength={8} disabled={props.passwordUpdating} required />
              </div>
            </div>}
            {!props.recoveryMode && <label className={styles.remember}><input {...formControlCompatibility} type="checkbox" checked={props.rememberMe} onChange={event => props.onRememberChange(event.target.checked)} /><span>{t("Remember me")}</span></label>}
            {props.notice && <p id="login-notice" className={styles.error} role="alert">{props.notice}</p>}
            {props.help && <p className={styles.help} role="status">{props.help}</p>}
            {props.recoveryMode ? <button {...formControlCompatibility} className={`${styles.submit} ${styles.recoverySubmit}`} type="submit" disabled={props.passwordUpdating || props.unavailable}>
              {props.passwordUpdating ? t("Updating password…") : t("Update Password")}
            </button> : <div className={`${styles.submitTrack} ${ready ? styles.ready : ""}`} data-testid="signin-track" data-ready={ready} style={{ "--chase": chase } as CSSProperties} onPointerMove={event => {
              if (!playful || ready || props.signingIn) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              setChase(event.clientX - bounds.left < bounds.width / 2 ? 1 : -1);
            }} onPointerLeave={event => {
              if (event.pointerType !== "touch") setChase(0);
            }} onTouchStart={event => {
              if (!playful || ready || props.signingIn) return;
              const touch = event.touches[0];
              if (!touch) return;
              touchStartX.current = touch.clientX;
              touchMoved.current = false;
              const bounds = event.currentTarget.getBoundingClientRect();
              setChase(touch.clientX - bounds.left < bounds.width / 2 ? 1 : -1);
            }} onTouchMove={event => {
              if (!playful || ready || props.signingIn) return;
              const touch = event.touches[0];
              if (!touch) return;
              if (touchStartX.current !== null && Math.abs(touch.clientX - touchStartX.current) > 8) {
                touchMoved.current = true;
              }
              const bounds = event.currentTarget.getBoundingClientRect();
              setChase(touch.clientX - bounds.left < bounds.width / 2 ? 1 : -1);
            }} onTouchEnd={() => {
              touchStartX.current = null;
              if (!touchMoved.current) setChase(0);
            }} onTouchCancel={() => {
              touchStartX.current = null;
              touchMoved.current = false;
              setChase(0);
            }}>
            <button {...formControlCompatibility} className={styles.submit} type="submit" disabled={props.signingIn || props.unavailable}>
              {props.signingIn && <LoaderCircle size={16} className={styles.spinner} aria-hidden="true" />}
              {props.signingIn ? t("Signing in…") : t("Sign In")}
            </button>
            </div>}
          </ValidatedForm>
          {wave && <div className={styles.socialSection}>
            <div className={styles.divider}><span>{t("or continue with")}</span></div>
            <div className={styles.socials}>
              {[{ name: "Google", icon: <span className={styles.google}>G</span> }, { name: "Facebook", icon: <b className={styles.facebook}>f</b> }, { name: "Apple", icon: <Apple size={20} /> }, { name: "Discord", icon: <Gamepad2 size={20} /> }, { name: "TikTok", icon: <Music2 size={20} /> }].map(({ name, icon }) => <button {...formControlCompatibility} key={name} type="button" disabled aria-label={`${name} sign-in unavailable`} title={t("Social sign-in is not configured.")}>{icon}</button>)}
            </div>
          </div>}
        </section>
      </div>
    </main>
    </div>
  );
}
