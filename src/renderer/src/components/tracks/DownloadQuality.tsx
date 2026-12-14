import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { call } from "@/lib/sky";
import { useT } from "@/i18n";
import { useUi } from "@/state/ui";
import Icon from "../ui/Icon";

export default function DownloadQuality() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const download = useUi((s) => s.download);
  const close = useUi((s) => s.closeDownload);
  const toast = useUi((s) => s.showToast);
  const reduced = useReducedMotion();
  const save = async (quality: string) => {
    if (!download) return;
    setBusy(true);
    try {
      await call("data:saveTrack", download.track.id, quality, download.track.title);
      close();
    } catch {
      toast(t.downloadFailed);
      close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <AnimatePresence>
      {download && (
        <motion.div
          className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.14 } }}
          transition={{ duration: reduced ? 0 : 0.16, ease: "easeOut" }}
          onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close(); }}
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="download-quality-title"
            className="float-card w-full max-w-sm rounded-xl border border-glow/30 p-5 shadow-2xl"
            initial={reduced ? false : { opacity: 0, y: 12, scale: 0.96, rotate: -0.6 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: reduced ? 0 : 0.1 } }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 360, damping: 28 }}
          >
            <motion.div className="mb-4 flex items-start gap-3" initial={reduced ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduced ? 0 : 0.05, duration: 0.18 }}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-glow/10 text-glow"><Icon name="download" size={19} /></span>
              <div className="min-w-0"><h2 id="download-quality-title" className="font-type text-sm text-text">{t.downloadQuality}</h2><p className="mt-1 truncate text-xs text-muted">{download.track.title}</p></div>
            </motion.div>
            <div className="space-y-1">
              {download.options.map(({ quality }, index) => (
                <motion.button key={quality} type="button" disabled={busy} onClick={() => void save(quality)} className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm text-text transition-colors hover:bg-glow/10 hover:text-glow disabled:opacity-50" initial={reduced ? false : { opacity: 0, x: -5 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: reduced ? 0 : 0.075 + index * 0.045, duration: 0.16 }} whileHover={reduced || busy ? undefined : { x: 2 }}>
                  <span>{quality}</span><Icon name="download" size={16} className="text-muted" />
                </motion.button>
              ))}
            </div>
            <motion.button type="button" disabled={busy} onClick={close} className="mt-3 w-full rounded-lg px-3 py-2 text-xs text-muted hover:bg-[var(--row-hover)] hover:text-text disabled:opacity-50" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: reduced ? 0 : 0.14, duration: 0.16 }}>{t.cancel}</motion.button>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
