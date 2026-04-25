import { useState } from "react";
import { toast } from "sonner";
import {
  UploadCloud,
  FileText,
  Check,
  Copy,
  Clock,
  X,
  Loader2,
  Scissors,
  FileEdit,
  ArrowLeft,
} from "lucide-react";
import {
  useCreateTextShare,
  useRequestUploadUrl,
  useCreateFileShares,
  type Grouping,
} from "@workspace/api-client-react";
import {
  encryptForKey,
  encryptTextForKey,
  generateAccessKey,
} from "@/lib/crypto";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { PdfEditor } from "@/components/pdf-editor";
import { MediaTrimmer } from "@/components/media-trimmer";

const PRESETS = [
  { label: "5 min", value: 5 },
  { label: "15 min", value: 15 },
  { label: "30 min", value: 30 },
  { label: "1 hr", value: 60 },
  { label: "3 hr", value: 180 },
  { label: "5 hr", value: 300 },
];

function isPdf(f: File): boolean {
  return f.type === "application/pdf" || /\.pdf$/i.test(f.name);
}

function isMedia(f: File): boolean {
  return (
    f.type.startsWith("audio/") ||
    f.type.startsWith("video/") ||
    /\.(mp3|wav|m4a|ogg|mp4|mov|webm|mkv|avi)$/i.test(f.name)
  );
}

function isUneditableDoc(f: File): boolean {
  return /\.(doc|docx|ppt|pptx|xls|xlsx)$/i.test(f.name);
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

function formatExpiry(min: number): string {
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return h % 1 === 0 ? `${h} hr` : `${h.toFixed(1)} hr`;
}

export function UploadPage() {
  const [mode, setMode] = useState<"text" | "files">("files");
  const [textContent, setTextContent] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [expiryMinutes, setExpiryMinutes] = useState(30);
  const [grouping, setGrouping] = useState<Grouping>("grouped");
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState<Record<number, number>>({});
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editorKind, setEditorKind] = useState<"pdf" | "media" | null>(null);
  const [result, setResult] = useState<
    | { type: "text"; key: string; expiresAt: string }
    | {
        type: "files";
        shares: { key: string; expiresAt: string; filenames: string[] }[];
      }
    | null
  >(null);

  const createTextShare = useCreateTextShare();
  const requestUploadUrl = useRequestUploadUrl();
  const createFileShares = useCreateFileShares();

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming);
    setFiles((prev) => [...prev, ...arr]);
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const replaceFile = (idx: number, newFile: File) => {
    setFiles((prev) => prev.map((f, i) => (i === idx ? newFile : f)));
    toast.success(`Updated: ${newFile.name}`);
  };

  const openEditor = (idx: number) => {
    const f = files[idx];
    if (!f) return;
    if (isPdf(f)) {
      setEditingIdx(idx);
      setEditorKind("pdf");
    } else if (isMedia(f)) {
      setEditingIdx(idx);
      setEditorKind("media");
    } else if (isUneditableDoc(f)) {
      toast.message("Page selection isn't available for this format", {
        description:
          "DOC, DOCX, PPT, and similar formats are uploaded as-is.",
      });
    } else {
      toast.message("No editor available for this file type");
    }
  };

  const submitTextWithRetry = async (
    text: string,
    minutes: number,
    attempt = 0,
  ): Promise<{ key: string; expiresAt: string }> => {
    const key = generateAccessKey();
    const { encText, envelope } = await encryptTextForKey(text, key);
    try {
      const res = await createTextShare.mutateAsync({
        data: { key, encText, encryption: envelope, expiryMinutes: minutes },
      });
      return { key: res.key, expiresAt: res.expiresAt };
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409 && attempt < 5) {
        return submitTextWithRetry(text, minutes, attempt + 1);
      }
      throw err;
    }
  };

  const handleTextSubmit = async () => {
    if (!textContent.trim()) {
      toast.error("Type something to share first");
      return;
    }
    setIsUploading(true);
    try {
      const out = await submitTextWithRetry(textContent, expiryMinutes);
      setResult({ type: "text", key: out.key, expiresAt: out.expiresAt });
      toast.success("Encrypted text share ready");
    } catch (err) {
      console.error(err);
      toast.error("Failed to create text share");
    } finally {
      setIsUploading(false);
    }
  };

  const submitFilesWithRetry = async (
    groups: {
      key: string;
      items: {
        filename: string;
        mimeType: string;
        size: number;
        objectPath: string;
        encryption: { wrappedKey: string; salt: string; keyIv: string; contentIv: string };
      }[];
    }[],
    minutes: number,
    attempt = 0,
  ): Promise<{ key: string; expiresAt: string; filenames: string[] }[]> => {
    try {
      const res = await createFileShares.mutateAsync({
        data: { shares: groups, expiryMinutes: minutes },
      });
      return res.shares;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409 && attempt < 5) {
        const reKeyed = groups.map((g) => ({ ...g, key: generateAccessKey() }));
        return submitFilesWithRetry(reKeyed, minutes, attempt + 1);
      }
      throw err;
    }
  };

  const handleFilesSubmit = async () => {
    if (files.length === 0) {
      toast.error("Pick at least one file first");
      return;
    }
    setIsUploading(true);
    setProgress({});

    const uploadedItems: {
      filename: string;
      mimeType: string;
      size: number;
      objectPath: string;
      encryption: { wrappedKey: string; salt: string; keyIv: string; contentIv: string };
      accessKey: string;
    }[] = [];

    try {
      const groupAccessKey = grouping === "grouped" ? generateAccessKey() : null;

      for (let i = 0; i < files.length; i++) {
        const file = files[i]!;
        const contentType = file.type || "application/octet-stream";
        setProgress((p) => ({ ...p, [i]: 2 }));

        const accessKey = groupAccessKey ?? generateAccessKey();
        const buf = await file.arrayBuffer();
        const { ciphertext, envelope } = await encryptForKey(buf, accessKey);
        setProgress((p) => ({ ...p, [i]: 8 }));

        const { uploadURL, objectPath } = await requestUploadUrl.mutateAsync({
          data: {
            name: `${file.name}.enc`,
            size: ciphertext.byteLength,
            contentType: "application/octet-stream",
          },
        });

        const blob = new Blob([ciphertext as BlobPart], {
          type: "application/octet-stream",
        });
        await uploadWithProgress(uploadURL, blob, "application/octet-stream", (pct) => {
          setProgress((p) => ({ ...p, [i]: 8 + Math.round(pct * 0.92) }));
        });
        setProgress((p) => ({ ...p, [i]: 100 }));

        uploadedItems.push({
          filename: file.name,
          mimeType: contentType,
          size: file.size,
          objectPath,
          encryption: envelope,
          accessKey,
        });
      }

      const groups: {
        key: string;
        items: {
          filename: string;
          mimeType: string;
          size: number;
          objectPath: string;
          encryption: { wrappedKey: string; salt: string; keyIv: string; contentIv: string };
        }[];
      }[] = [];

      if (grouping === "grouped") {
        groups.push({
          key: groupAccessKey!,
          items: uploadedItems.map(({ accessKey: _ak, ...rest }) => rest),
        });
      } else {
        for (const it of uploadedItems) {
          const { accessKey, ...rest } = it;
          groups.push({ key: accessKey, items: [rest] });
        }
      }

      const created = await submitFilesWithRetry(groups, expiryMinutes);
      setResult({ type: "files", shares: created });
      toast.success("Encrypted share keys ready");
    } catch (err) {
      console.error(err);
      toast.error("Upload failed — please try again");
    } finally {
      setIsUploading(false);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard");
  };

  if (result) {
    return (
      <div className="flex-1 flex items-start justify-center p-4 lg:p-8">
        <Card className="w-full max-w-xl border-primary/30 shadow-xl">
          <CardHeader className="text-center pb-4">
            <div className="mx-auto w-14 h-14 bg-primary/15 rounded-full flex items-center justify-center mb-3">
              <Check className="w-7 h-7 text-primary" />
            </div>
            <CardTitle className="text-3xl">
              {result.type === "text" ? "Share key ready" : "Share keys ready"}
            </CardTitle>
            <CardDescription>
              Hand the key off — it disappears at{" "}
              {new Date(
                result.type === "text"
                  ? result.expiresAt
                  : result.shares[0]?.expiresAt ?? new Date().toISOString(),
              ).toLocaleTimeString()}
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.type === "text" ? (
              <KeyCard
                share={{
                  key: result.key,
                  expiresAt: result.expiresAt,
                  filenames: ["Text snippet"],
                }}
                onCopy={() => copy(result.key)}
              />
            ) : (
              <div className="space-y-3">
                {result.shares.map((s) => (
                  <KeyCard
                    key={s.key}
                    share={s}
                    onCopy={() => copy(s.key)}
                    showFilenames={grouping === "individual" || result.shares.length > 1}
                  />
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setResult(null);
                  setFiles([]);
                  setTextContent("");
                  setProgress({});
                }}
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Share something else
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col items-center p-4 lg:p-8 max-w-2xl mx-auto w-full">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold mb-2">Create a share</h1>
        <p className="text-muted-foreground">
          Trim, pick, and send. Auto-deletes when the timer's up.
        </p>
      </div>

      <Tabs value={mode} onValueChange={(v) => setMode(v as "text" | "files")} className="w-full">
        <TabsList className="grid w-full grid-cols-2 mb-6 bg-muted/50 p-1 rounded-xl">
          <TabsTrigger
            value="files"
            className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all"
          >
            <UploadCloud className="w-4 h-4 mr-2" /> Files
          </TabsTrigger>
          <TabsTrigger
            value="text"
            className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground transition-all"
          >
            <FileText className="w-4 h-4 mr-2" /> Text
          </TabsTrigger>
        </TabsList>

        <Card className="border-border/50 shadow-sm">
          <CardContent className="p-6 space-y-6">
            <TabsContent value="files" className="mt-0 space-y-6">
              <DropZone
                onFiles={addFiles}
                disabled={isUploading}
              />

              {files.length > 0 && (
                <div className="space-y-2">
                  {files.map((f, i) => (
                    <FileRow
                      key={`${f.name}-${i}`}
                      file={f}
                      progress={progress[i]}
                      isUploading={isUploading}
                      onEdit={() => openEditor(i)}
                      onRemove={() => removeFile(i)}
                    />
                  ))}
                </div>
              )}

              {files.length > 1 && (
                <div className="space-y-3 pt-4 border-t border-border/50">
                  <Label className="text-base">Key grouping</Label>
                  <RadioGroup
                    value={grouping}
                    onValueChange={(v) => setGrouping(v as Grouping)}
                    className="flex flex-col gap-2"
                  >
                    <label
                      htmlFor="r-grouped"
                      className="flex items-start gap-3 p-3 rounded-lg border border-border hover-elevate cursor-pointer"
                    >
                      <RadioGroupItem value="grouped" id="r-grouped" className="mt-0.5" />
                      <div>
                        <div className="font-medium text-sm">One key for all files</div>
                        <div className="text-xs text-muted-foreground">
                          Recipient enters one code and gets every file.
                        </div>
                      </div>
                    </label>
                    <label
                      htmlFor="r-individual"
                      className="flex items-start gap-3 p-3 rounded-lg border border-border hover-elevate cursor-pointer"
                    >
                      <RadioGroupItem value="individual" id="r-individual" className="mt-0.5" />
                      <div>
                        <div className="font-medium text-sm">A separate key per file</div>
                        <div className="text-xs text-muted-foreground">
                          Send each key to whoever needs that one file.
                        </div>
                      </div>
                    </label>
                  </RadioGroup>
                </div>
              )}
            </TabsContent>

            <TabsContent value="text" className="mt-0">
              <Textarea
                placeholder="Paste a snippet, a note, a URL, anything…"
                className="min-h-[200px] resize-none text-base p-4"
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
              />
              <div className="text-right text-xs text-muted-foreground mt-2">
                {textContent.length.toLocaleString()} chars
              </div>
            </TabsContent>

            <div className="space-y-4 pt-4 border-t border-border/50">
              <div className="flex items-center justify-between">
                <Label className="text-base flex items-center gap-2">
                  <Clock className="w-4 h-4" /> Auto-deletes after
                </Label>
                <span className="text-sm font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-md">
                  {formatExpiry(expiryMinutes)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setExpiryMinutes(p.value)}
                    className={
                      "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors " +
                      (expiryMinutes === p.value
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground border-border hover-elevate")
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <Slider
                value={[expiryMinutes]}
                min={5}
                max={300}
                step={5}
                onValueChange={(v) => setExpiryMinutes(v[0]!)}
              />
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>5 min</span>
                <span>1 hr</span>
                <span>3 hr</span>
                <span>5 hr</span>
              </div>
            </div>

            <Button
              className="w-full py-6 text-lg font-semibold"
              onClick={mode === "files" ? handleFilesSubmit : handleTextSubmit}
              disabled={isUploading}
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-5 h-5 mr-2 animate-spin" /> Uploading…
                </>
              ) : (
                "Generate key"
              )}
            </Button>
          </CardContent>
        </Card>
      </Tabs>

      {editingIdx !== null && editorKind === "pdf" && files[editingIdx] && (
        <PdfEditor
          file={files[editingIdx]!}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditingIdx(null);
              setEditorKind(null);
            }
          }}
          onConfirm={(nf) => replaceFile(editingIdx, nf)}
        />
      )}
      {editingIdx !== null && editorKind === "media" && files[editingIdx] && (
        <MediaTrimmer
          file={files[editingIdx]!}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditingIdx(null);
              setEditorKind(null);
            }
          }}
          onConfirm={(nf) => replaceFile(editingIdx, nf)}
        />
      )}
    </div>
  );
}

function DropZone({ onFiles, disabled }: { onFiles: (f: FileList) => void; disabled: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onClick={() => !disabled && document.getElementById("file-upload-input")?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setHover(true);
      }}
      onDragLeave={() => setHover(false)}
      onDrop={(e) => {
        e.preventDefault();
        setHover(false);
        if (!disabled && e.dataTransfer?.files) onFiles(e.dataTransfer.files);
      }}
      className={
        "border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors " +
        (hover
          ? "border-primary bg-primary/10"
          : "border-primary/25 hover:bg-primary/5") +
        (disabled ? " opacity-50 pointer-events-none" : "")
      }
    >
      <input
        type="file"
        id="file-upload-input"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <UploadCloud className="w-12 h-12 text-primary/60 mx-auto mb-3" />
      <p className="text-base font-medium">Click to pick files</p>
      <p className="text-xs text-muted-foreground mt-1">
        or drop them here — PDFs, audio, video, anything
      </p>
    </div>
  );
}

function FileRow({
  file,
  progress,
  isUploading,
  onEdit,
  onRemove,
}: {
  file: File;
  progress?: number;
  isUploading: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const editable = isPdf(file) || isMedia(file);
  const editLabel = isPdf(file) ? "Pages" : isMedia(file) ? "Trim" : "Edit";
  const EditIcon = isMedia(file) ? Scissors : FileEdit;

  return (
    <div className="p-3 bg-muted/30 rounded-lg border border-border/50 space-y-2">
      <div className="flex items-center gap-3">
        <FileText className="w-5 h-5 text-primary shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium">{file.name}</div>
          <div className="text-xs text-muted-foreground">
            {formatBytes(file.size)}
            {file.type ? ` · ${file.type}` : ""}
          </div>
        </div>
        {editable && (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={onEdit}
            disabled={isUploading}
          >
            <EditIcon className="w-3.5 h-3.5 mr-1.5" />
            {editLabel}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          disabled={isUploading}
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
      {typeof progress === "number" && progress > 0 && (
        <div className="w-full h-1.5 bg-background rounded-full overflow-hidden">
          <div
            className="h-full bg-primary transition-[width] duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

function KeyCard({
  share,
  onCopy,
  showFilenames,
}: {
  share: { key: string; expiresAt: string; filenames: string[] };
  onCopy: () => void;
  showFilenames?: boolean;
}) {
  return (
    <div className="p-6 bg-background rounded-xl border-2 border-primary/20 hover-elevate text-center">
      <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
        Access key
      </div>
      <div className="text-5xl md:text-6xl font-mono tracking-[0.25em] font-bold text-primary mb-3 select-all">
        {share.key}
      </div>
      {showFilenames && (
        <div className="text-xs text-muted-foreground mb-3 truncate">
          {share.filenames.join(", ")}
        </div>
      )}
      <div className="text-xs text-muted-foreground mb-4">
        <Clock className="w-3 h-3 inline mr-1 -mt-0.5" />
        Expires {new Date(share.expiresAt).toLocaleTimeString()}
      </div>
      <Button variant="outline" className="w-full gap-2" onClick={onCopy}>
        <Copy className="w-4 h-4" />
        Copy key
      </Button>
    </div>
  );
}

function uploadWithProgress(
  url: string,
  body: Blob | File,
  contentType: string,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload failed with status ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(body);
  });
}
