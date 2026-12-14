// S0 Pair (design/screens/Main.dc.html): four numbered step rows, one gold primary button acting on the current
// step, "No Google, Apple or Microsoft account". Shown instead of the shell while the phone is not paired.
// Step 3 redeems the code (the one POST /devices/pair) so a wrong, used or expired code shows at once; step 4 names
// the phone and stores the pairing (ISSUES 14, A).
import { useEffect, useRef, useState } from "react";
import { HoardMark } from "../components/HoardMark";
import { StatusDot } from "../components/StatusDot";
import { parsePairPayload } from "../pairing/payload";
import { finishPairing, redeemCode, suggestedName, trustCheck, type PairFailure, type Pending } from "../pairing/session";
import type { Connection } from "../shell/hook";

/** 5 = every step done (paired; Home opens a moment later). */
type Step = 1 | 2 | 3 | 4 | 5;
type RowState = "todo" | "current" | "done" | "error";

const STEPS: { title: string; todo: string; ok: string; action: string }[] = [
  { title: "Tailscale on Headscale", todo: "Sign in to your Headscale; the dashboard shows a QR pre-auth key", ok: "Joined the tailnet", action: "I've joined the tailnet" },
  { title: "Trust the Netting CA", todo: "Install the certificate profile, turn on full trust", ok: "Certificate trusted", action: "Check certificate" },
  { title: "Scan pairing code", todo: "Single use, valid 10 min", ok: "Paired · device token received", action: "Scan pairing code" },
  { title: "Name this phone", todo: "Shown on notes from this phone", ok: "Named", action: "Finish pairing" },
];

const FAILURE: Record<PairFailure, string> = {
  payload: "That is not a Hoard pairing code. Copy the whole code from Add phone on the dashboard (it starts with hoard-pair:v1:).",
  code: "This pairing code is wrong, already used or expired. Make a new one on the dashboard and try again.",
  network: "Netting did not answer. Check Tailscale is connected, then try again.",
  refused: "Netting refused this pairing. Make a new code on the dashboard and try again.",
};

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;
const barcodeDetector = (): DetectorCtor | null =>
  typeof window !== "undefined" && "BarcodeDetector" in window ? ((window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector) : null;

export function PairScreen({ connection, revokedNotice, server }: { connection: Connection; revokedNotice: boolean; server: string }) {
  const [step, setStep] = useState<Step>(1);
  const [caFailed, setCaFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [scanning, setScanning] = useState(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const rowState = (n: Step): RowState => {
    if (n === 2 && step === 2 && caFailed) return "error";
    if (n < step) return "done";
    return n === step ? "current" : "todo";
  };

  async function act() {
    if (busy) return;
    setBusy(true);
    try {
      if (step === 1) {
        setError(null);
        setStep(2);
      } else if (step === 2) {
        const r = await trustCheck();
        if (!live.current) return;
        if (r === "ok") {
          setCaFailed(false);
          setError(null);
          setStep(3);
        } else if (r === "ca-untrusted") {
          setCaFailed(true);
          setError("Hoard could not reach Netting securely. Install and trust the Netting certificate, then check again.");
        } else {
          setCaFailed(false);
          setError("Netting is not answering. Check the server is running, then check again.");
        }
      } else if (step === 3) {
        if (!code.trim()) {
          if (barcodeDetector()) setScanning(true);
          else setError("Type or paste the pairing code from Add phone on the dashboard.");
          return;
        }
        const suggested = name.trim() || suggestedName();
        const r = await redeemCode(code, suggested).catch(() => ({ ok: false as const, why: "network" as const }));
        if (!live.current) return;
        if (!r.ok) {
          setError(FAILURE[r.why]);
          return;
        }
        setError(null);
        setPending(r.pending);
        setName(suggested);
        setStep(4);
      } else if (step === 4 && pending) {
        setError(null);
        setStep(5);
        await finishPairing(pending, name).catch(() => {
          if (!live.current) return;
          setStep(4);
          setError("Hoard could not save the pairing on this phone. Try again.");
        });
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }

  const label = step === 5 ? "Paired · opening Hoard" : step === 3 && (code.trim() || !barcodeDetector()) ? "Pair with this code" : STEPS[step - 1].action;

  return (
    <div className="pair" data-testid="screen-pair">
      <div className="pair__bar">
        <span className="pair__mark">
          <HoardMark width={30} height={30} />
        </span>
        <StatusDot connection={connection} />
      </div>
      <div className="pair__body">
        <div className="pair__intro">
          <div className="pair__eyebrow">Netting · {server}</div>
          <h1 className="pair__title">Pair this phone</h1>
          <p className="pair__lede">Open Add phone on your Netting dashboard. Everything goes over your own tailnet.</p>
        </div>
        {revokedNotice ? (
          <p className="pair__notice" data-testid="pair-notice" role="status">
            This phone was removed from Netting, so Hoard cleared what it had saved. Pair it again.
          </p>
        ) : null}
        <ol className="pair__steps">
          {STEPS.map((s, i) => {
            const n = (i + 1) as Step;
            const st = rowState(n);
            return (
              <li key={n} className="pair-step" data-testid={`pair-step-${n}`} data-state={st} aria-current={st === "current" ? "step" : undefined}>
                <div className="pair-step__row">
                  <span className="pair-step__badge" aria-hidden="true">
                    {st === "done" ? "✓" : st === "error" ? "!" : n}
                  </span>
                  <span className="pair-step__text">
                    <span className="pair-step__title">{s.title}</span>
                    <span className="pair-step__detail">{st === "done" ? s.ok : s.todo}</span>
                  </span>
                  <span className="pair-step__state">{st === "done" ? "Done" : st === "current" ? "Now" : st === "error" ? "Fix" : ""}</span>
                </div>
                {n === 2 && caFailed && step === 2 ? <CaHelp /> : null}
                {n === 3 && step === 3 ? (
                  <div className="pair-field">
                    <label className="pair-field__label" htmlFor="pair-code">
                      Pairing code
                    </label>
                    <input
                      id="pair-code"
                      className="pair-field__input"
                      data-testid="pair-code-input"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="hoard-pair:v1:…"
                      autoCapitalize="off"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <PayloadServer text={code} />
                    {barcodeDetector() && !scanning ? (
                      <button type="button" className="pair-link" onClick={() => setScanning(true)}>
                        Scan with the camera
                      </button>
                    ) : null}
                    {scanning ? (
                      <Scanner
                        onCode={(text) => {
                          setScanning(false);
                          setCode(text);
                        }}
                        onClose={() => setScanning(false)}
                      />
                    ) : null}
                  </div>
                ) : null}
                {n === 4 && step === 4 ? (
                  <div className="pair-field">
                    <label className="pair-field__label" htmlFor="pair-name">
                      Phone name
                    </label>
                    <input id="pair-name" className="pair-field__input" data-testid="pair-name-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        {error ? (
          <p className="pair__error" data-testid="pair-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="pair__foot">
        <button type="button" className="pair__primary" data-testid="pair-primary" onClick={() => void act()} aria-busy={busy || undefined}>
          {caFailed && step === 2 ? "Check again" : label}
        </button>
        <div className="pair__fine">No Google, Apple or Microsoft account</div>
      </div>
    </div>
  );
}

/** Step 3 shows which server the code belongs to before anything is sent (review r1). */
function PayloadServer({ text }: { text: string }) {
  if (!text.trim()) return null;
  const p = parsePairPayload(text);
  if (!p) return null;
  const host = p.origin.replace(/^https?:\/\//, ""); // validated: host[:port] only
  return (
    <p className="pair-step__detail" data-testid="pair-origin">
      Pairs with <strong>{host}</strong>
      {p.origin.startsWith("http://") ? " (local test server, not encrypted)" : ""}
    </p>
  );
}

/** How to install and trust the Netting CA (SPEC Connection model 1). */
function CaHelp() {
  return (
    <div className="pair-ca" data-testid="pair-ca-help">
      <div className="pair-ca__item" data-testid="pair-ca-ios">
        <strong>iOS:</strong> open the certificate link on the dashboard and install the profile (Settings, Profile Downloaded, Install). Then
        go to Settings, General, About, Certificate Trust Settings and turn on full trust for the Netting CA.
      </div>
      <div className="pair-ca__item" data-testid="pair-ca-android">
        <strong>Android:</strong> download the certificate from the dashboard, then Settings, Security, Encryption and credentials, Install a
        certificate, CA certificate. It shows as a user certificate under Trusted credentials.
      </div>
    </div>
  );
}

/** Camera scan with the browser's BarcodeDetector (no QR library). Only offered where it exists. */
function Scanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const found = useRef(onCode);
  found.current = onCode;
  useEffect(() => {
    const Ctor = barcodeDetector();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setFailed(true);
      return;
    }
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const detector = new Ctor({ formats: ["qr_code"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (s) => {
        stream = s;
        if (stopped || !video.current) return;
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const codes = await detector.detect(video.current);
            const hit = codes.find((f) => f.rawValue.trim().startsWith("hoard-pair:"));
            if (hit) return found.current(hit.rawValue.trim());
          } catch {
            // a frame that could not be read; try the next one
          }
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      })
      .catch(() => setFailed(true));
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="pair-scan">
      {failed ? <p className="pair-step__detail">The camera is not available. Type or paste the code instead.</p> : <video ref={video} className="pair-scan__video" muted playsInline />}
      <button type="button" className="pair-link" onClick={onClose}>
        Close camera
      </button>
    </div>
  );
}
