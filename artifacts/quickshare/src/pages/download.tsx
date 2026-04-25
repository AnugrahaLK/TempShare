import { useState } from "react";
import { toast } from "sonner";
import { DownloadCloud, Loader2, Copy, File, Lock } from "lucide-react";
import { useGetShare, getGetShareQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { decryptForKey, decryptTextForKey, type EncryptionEnvelope } from "@/lib/crypto";

export function DownloadPage() {
  const [key, setKey] = useState("");
  const [submittedKey, setSubmittedKey] = useState("");
  const [decryptedText, setDecryptedText] = useState<string | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const { data: share, isLoading, error } = useGetShare(submittedKey, {
    query: {
      queryKey: getGetShareQueryKey(submittedKey),
      enabled: !!submittedKey && /^[0-9]{6}$/.test(submittedKey),
      retry: false,
    },
  });

  const reset = () => {
    setKey("");
    setSubmittedKey("");
    setDecryptedText(null);
    setDecryptError(null);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!/^[0-9]{6}$/.test(key)) {
      toast.error("Please enter a valid 6-digit key");
      return;
    }
    setDecryptedText(null);
    setDecryptError(null);
    setSubmittedKey(key);
  };

  const decryptText = async () => {
    if (!share || share.type !== "text" || !share.encText || !share.encryption) return;
    setDecrypting(true);
    setDecryptError(null);
    try {
      const plain = await decryptTextForKey(
        share.encText,
        share.encryption as EncryptionEnvelope,
        submittedKey,
      );
      setDecryptedText(plain);
    } catch (err) {
      console.error(err);
      setDecryptError(
        "Could not decrypt — the access key may be wrong or the data is corrupted.",
      );
    } finally {
      setDecrypting(false);
    }
  };

  const downloadFile = async (file: {
    id: string;
    filename: string;
    mimeType: string;
    downloadPath: string;
    encryption: EncryptionEnvelope;
  }) => {
    setDownloadingId(file.id);
    try {
      const res = await fetch(`/api${file.downloadPath}`);
      if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
      const cipherBuf = new Uint8Array(await res.arrayBuffer());
      const plain = await decryptForKey(cipherBuf, file.encryption, submittedKey);
      const blob = new Blob([plain as BlobPart], {
        type: file.mimeType || "application/octet-stream",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2_000);
    } catch (err) {
      console.error(err);
      toast.error(`Couldn't decrypt ${file.filename}`);
    } finally {
      setDownloadingId(null);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success("Copied to clipboard!");
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 lg:p-8 max-w-2xl mx-auto w-full relative">
      <div className="mb-12 text-center z-10">
        <h1 className="text-3xl font-bold mb-2">Receive Share</h1>
        <p className="text-muted-foreground">
          Enter the 6-digit key. Decryption happens right here in your browser.
        </p>
      </div>

      <Card className="w-full border-primary/20 shadow-lg green-flip-reverse z-10">
        <CardContent className="p-8 sm:p-12">
          {!share && !isLoading && (
            <form onSubmit={handleSubmit} className="flex flex-col items-center space-y-8">
              <div className="bg-background/50 p-6 rounded-2xl border border-border/50">
                <InputOTP
                  maxLength={6}
                  value={key}
                  onChange={setKey}
                  onComplete={() => setSubmittedKey(key)}
                  autoFocus
                >
                  <InputOTPGroup className="gap-2 sm:gap-4">
                    {[...Array(6)].map((_, i) => (
                      <InputOTPSlot
                        key={i}
                        index={i}
                        className="w-12 h-14 sm:w-16 sm:h-20 text-2xl sm:text-4xl font-bold font-mono rounded-xl border-2 bg-background data-[state=active]:border-primary"
                      />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <Button
                type="submit"
                size="lg"
                className="w-full max-w-xs text-lg py-6"
                disabled={key.length !== 6}
              >
                Retrieve Items
              </Button>
              {error && (
                <p className="text-destructive font-medium text-center">
                  Share not found, expired, or you've made too many attempts. Try again in a minute.
                </p>
              )}
            </form>
          )}

          {isLoading && (
            <div className="flex flex-col items-center justify-center py-12 space-y-4">
              <Loader2 className="w-12 h-12 text-primary animate-spin" />
              <p className="text-lg font-medium">Looking up vault…</p>
            </div>
          )}

          {share && (
            <div className="space-y-6 w-full animate-in fade-in zoom-in duration-300">
              <div className="flex items-center justify-between border-b border-border/50 pb-4">
                <div>
                  <h3 className="text-xl font-bold">Secure delivery</h3>
                  <p className="text-sm text-muted-foreground">
                    Expires at {new Date(share.expiresAt).toLocaleTimeString()}
                  </p>
                </div>
                <div className="bg-primary/10 text-primary px-3 py-1 rounded-full text-sm font-medium flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  {share.type === "text" ? "Encrypted text" : `${share.files.length} encrypted file${share.files.length === 1 ? "" : "s"}`}
                </div>
              </div>

              {share.type === "text" ? (
                <div className="space-y-4">
                  {decryptedText === null ? (
                    <>
                      <div className="bg-muted/30 border border-dashed border-border/50 rounded-xl p-6 text-center text-sm text-muted-foreground">
                        Click below to decrypt this message in your browser. Nothing is sent back to the server.
                      </div>
                      {decryptError && (
                        <p className="text-destructive font-medium text-center">{decryptError}</p>
                      )}
                      <Button
                        className="w-full gap-2 py-6 text-lg"
                        onClick={decryptText}
                        disabled={decrypting}
                      >
                        {decrypting ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" /> Decrypting…
                          </>
                        ) : (
                          <>
                            <Lock className="w-5 h-5" /> Decrypt &amp; reveal
                          </>
                        )}
                      </Button>
                    </>
                  ) : (
                    <>
                      <div className="bg-muted/30 border border-border/50 rounded-xl p-6 relative group">
                        <pre className="whitespace-pre-wrap font-sans text-base">{decryptedText}</pre>
                      </div>
                      <Button
                        className="w-full gap-2 py-6 text-lg"
                        onClick={() => copyToClipboard(decryptedText)}
                      >
                        <Copy className="w-5 h-5" /> Copy text
                      </Button>
                    </>
                  )}
                  <Button variant="outline" className="w-full" onClick={reset}>
                    Look up another key
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  {share.files.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between bg-muted/30 border border-border/50 rounded-xl p-4"
                    >
                      <div className="flex items-center gap-4 overflow-hidden">
                        <div className="bg-primary/10 p-3 rounded-lg text-primary shrink-0">
                          <File className="w-6 h-6" />
                        </div>
                        <div className="overflow-hidden">
                          <p className="font-medium truncate" title={file.filename}>
                            {file.filename}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {(file.size / 1024 / 1024).toFixed(2)} MB • {file.mimeType}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="icon"
                        variant="outline"
                        className="ml-4 h-10 w-10 text-primary hover:bg-primary hover:text-primary-foreground border-primary/20 shrink-0"
                        onClick={() =>
                          downloadFile({
                            id: file.id,
                            filename: file.filename,
                            mimeType: file.mimeType,
                            downloadPath: file.downloadPath,
                            encryption: file.encryption as EncryptionEnvelope,
                          })
                        }
                        disabled={downloadingId === file.id}
                      >
                        {downloadingId === file.id ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <DownloadCloud className="w-5 h-5" />
                        )}
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" className="w-full mt-4" onClick={reset}>
                    Look up another key
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
