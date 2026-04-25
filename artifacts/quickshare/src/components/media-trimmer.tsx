import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Loader2, Scissors } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";

type MediaTrimmerProps = {
  file: File;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (newFile: File) => void;
};

function formatTime(s: number): string {
  if (!Number.isFinite(s)) return "--:--";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
}

export function MediaTrimmer({ file, open, onOpenChange, onConfirm }: MediaTrimmerProps) {
  const isVideo = file.type.startsWith("video/");
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string>("");
  const [duration, setDuration] = useState<number>(0);
  const [start, setStart] = useState<number>(0);
  const [end, setEnd] = useState<number>(0);
  const [trimming, setTrimming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ffmpegAvailable, setFfmpegAvailable] = useState(true);

  useEffect(() => {
    if (!open) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file, open]);

  useEffect(() => {
    if (!open) {
      setDuration(0);
      setStart(0);
      setEnd(0);
      setProgress(0);
      setTrimming(false);
    }
  }, [open]);

  const handleLoaded = () => {
    const d = mediaRef.current?.duration ?? 0;
    if (Number.isFinite(d) && d > 0) {
      setDuration(d);
      setStart(0);
      setEnd(d);
    }
  };

  const previewSegment = () => {
    if (!mediaRef.current) return;
    mediaRef.current.currentTime = start;
    mediaRef.current.play().catch(() => undefined);
    const handler = () => {
      if (!mediaRef.current) return;
      if (mediaRef.current.currentTime >= end) {
        mediaRef.current.pause();
        mediaRef.current.removeEventListener("timeupdate", handler);
      }
    };
    mediaRef.current.addEventListener("timeupdate", handler);
  };

  const trimAndConfirm = async () => {
    if (end <= start) {
      toast.error("End must be after start");
      return;
    }
    if (Math.abs(end - start - duration) < 0.05 && start < 0.05) {
      onConfirm(file);
      onOpenChange(false);
      return;
    }
    setTrimming(true);
    setProgress(0);
    try {
      const { FFmpeg } = await import("@ffmpeg/ffmpeg");
      const { fetchFile, toBlobURL } = await import("@ffmpeg/util");
      const ffmpeg = new FFmpeg();
      ffmpeg.on("progress", ({ progress }) => {
        setProgress(Math.max(0, Math.min(1, progress)));
      });
      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });

      const inputName = "input." + (file.name.split(".").pop() || "bin");
      const ext = file.name.split(".").pop() || (isVideo ? "mp4" : "mp3");
      const outputName = "output." + ext;

      await ffmpeg.writeFile(inputName, await fetchFile(file));
      await ffmpeg.exec([
        "-ss",
        start.toFixed(2),
        "-i",
        inputName,
        "-t",
        (end - start).toFixed(2),
        "-c",
        "copy",
        outputName,
      ]);

      const data = await ffmpeg.readFile(outputName);
      const blob = new Blob([(data as Uint8Array).buffer as ArrayBuffer], {
        type: file.type || (isVideo ? "video/mp4" : "audio/mpeg"),
      });
      const newName = file.name.replace(/(\.[^.]+)$/, "-trim$1");
      const newFile = new File([blob], newName, { type: blob.type });
      onConfirm(newFile);
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      setFfmpegAvailable(false);
      toast.error("Trimming failed — uploading original instead");
      onConfirm(file);
      onOpenChange(false);
    } finally {
      setTrimming(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="w-5 h-5" /> Trim {isVideo ? "video" : "audio"}
          </DialogTitle>
          <DialogDescription>{file.name}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl overflow-hidden bg-black/80 flex items-center justify-center">
            {isVideo ? (
              <video
                ref={mediaRef as React.RefObject<HTMLVideoElement>}
                src={url}
                controls
                onLoadedMetadata={handleLoaded}
                className="max-h-[320px] w-full"
              />
            ) : (
              <audio
                ref={mediaRef as React.RefObject<HTMLAudioElement>}
                src={url}
                controls
                onLoadedMetadata={handleLoaded}
                className="w-full p-4"
              />
            )}
          </div>

          <div className="space-y-3 px-1">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">Start: {formatTime(start)}</span>
              <span className="text-muted-foreground">Duration: {formatTime(duration)}</span>
              <span className="font-medium">End: {formatTime(end)}</span>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Start</label>
              <Slider
                value={[start]}
                min={0}
                max={Math.max(duration, 0.1)}
                step={0.1}
                onValueChange={(v) => setStart(Math.min(v[0], end - 0.1))}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">End</label>
              <Slider
                value={[end]}
                min={0}
                max={Math.max(duration, 0.1)}
                step={0.1}
                onValueChange={(v) => setEnd(Math.max(v[0], start + 0.1))}
              />
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Selection: {formatTime(end - start)}
              </span>
              <Button variant="outline" size="sm" onClick={previewSegment} disabled={trimming}>
                Preview selection
              </Button>
            </div>
          </div>

          {trimming && (
            <div className="space-y-2">
              <div className="text-sm text-muted-foreground">
                Processing… {Math.round(progress * 100)}%
              </div>
              <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-[width]"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {!ffmpegAvailable && (
            <div className="text-xs text-muted-foreground">
              Trim engine unavailable — original file will be uploaded.
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={trimming}>
            Cancel
          </Button>
          <Button onClick={trimAndConfirm} disabled={trimming || duration === 0}>
            {trimming ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Trimming…
              </>
            ) : (
              "Use trimmed clip"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
