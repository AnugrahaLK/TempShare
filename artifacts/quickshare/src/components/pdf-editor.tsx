import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, FileText } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

type PdfEditorProps = {
  file: File;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (newFile: File) => void;
};

export function PdfEditor({ file, open, onOpenChange, onConfirm }: PdfEditorProps) {
  const [loading, setLoading] = useState(true);
  const [pageCount, setPageCount] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [building, setBuilding] = useState(false);
  const cancelRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    cancelRef.current = false;
    setLoading(true);
    setThumbs([]);
    setSelected(new Set());

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        const workerUrl = (
          await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
        ).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

        const arrayBuf = await file.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: arrayBuf }).promise;
        if (cancelRef.current) return;
        setPageCount(pdf.numPages);
        setSelected(new Set(Array.from({ length: pdf.numPages }, (_, i) => i + 1)));

        const newThumbs: string[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelRef.current) return;
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 0.3 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
          newThumbs.push(canvas.toDataURL("image/jpeg", 0.7));
          setThumbs([...newThumbs]);
        }
      } catch (err) {
        console.error(err);
        toast.error("Could not load PDF");
        onOpenChange(false);
      } finally {
        if (!cancelRef.current) setLoading(false);
      }
    })();

    return () => {
      cancelRef.current = true;
    };
  }, [file, open, onOpenChange]);

  const toggle = (page: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(page)) next.delete(page);
      else next.add(page);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(Array.from({ length: pageCount }, (_, i) => i + 1)));
  };

  const clearAll = () => setSelected(new Set());

  const buildAndConfirm = async () => {
    if (selected.size === 0) {
      toast.error("Select at least one page");
      return;
    }
    if (selected.size === pageCount) {
      onConfirm(file);
      onOpenChange(false);
      return;
    }
    setBuilding(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const srcBytes = await file.arrayBuffer();
      const srcDoc = await PDFDocument.load(srcBytes);
      const newDoc = await PDFDocument.create();
      const sortedPages = Array.from(selected).sort((a, b) => a - b);
      const indices = sortedPages.map((p) => p - 1);
      const copied = await newDoc.copyPages(srcDoc, indices);
      copied.forEach((p) => newDoc.addPage(p));
      const outBytes = await newDoc.save();
      const blob = new Blob([new Uint8Array(outBytes)], {
        type: "application/pdf",
      });
      const newName = file.name.replace(/\.pdf$/i, "") + `-pages-${sortedPages.length}.pdf`;
      const newFile = new File([blob], newName, { type: "application/pdf" });
      onConfirm(newFile);
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      toast.error("Failed to build trimmed PDF");
    } finally {
      setBuilding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" /> Choose pages to upload
          </DialogTitle>
          <DialogDescription>
            {file.name} — {pageCount > 0 ? `${pageCount} pages, ${selected.size} selected` : "loading..."}
          </DialogDescription>
        </DialogHeader>

        {loading && thumbs.length === 0 ? (
          <div className="flex items-center justify-center p-12">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={selectAll}>
                Select all
              </Button>
              <Button variant="outline" size="sm" onClick={clearAll}>
                Clear
              </Button>
            </div>
            <ScrollArea className="h-[420px] pr-4">
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {thumbs.map((src, i) => {
                  const pageNum = i + 1;
                  const isSel = selected.has(pageNum);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => toggle(pageNum)}
                      className={
                        "relative rounded-lg overflow-hidden border-2 transition-all text-left " +
                        (isSel
                          ? "border-primary ring-2 ring-primary/30"
                          : "border-border hover:border-primary/50")
                      }
                    >
                      <img src={src} alt={`Page ${pageNum}`} className="w-full block bg-white" />
                      <div className="absolute top-1 left-1 bg-background/80 backdrop-blur rounded px-1.5 py-0.5 text-xs font-medium">
                        {pageNum}
                      </div>
                      <div className="absolute top-1 right-1">
                        <Checkbox checked={isSel} className="bg-background/80" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={building}>
            Cancel
          </Button>
          <Button onClick={buildAndConfirm} disabled={building || loading || selected.size === 0}>
            {building ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Building…
              </>
            ) : (
              `Use ${selected.size} page${selected.size === 1 ? "" : "s"}`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
