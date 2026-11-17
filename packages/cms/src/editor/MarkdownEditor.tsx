import { Image } from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import {
  Bold,
  Code,
  Code2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table,
  Undo2,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { isImage, useUpload } from "@/components/MediaGrid";
import { MediaPicker } from "@/components/MediaPicker";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import type { MediaEntry } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { tidyMarkdown, unwrapSoftBreaks } from "@/lib/markdown";
import { cn } from "@/lib/utils";

/**
 * Only what our Markdown dialect (GFM) can express: no underline, colors or
 * alignment, so saving never loses formatting.
 */
export function createExtensions(placeholder = "") {
  return [
    StarterKit.configure({
      underline: false,
      heading: { levels: [2, 3, 4] },
      link: { openOnClick: false, autolink: true },
    }),
    Image.configure({ inline: false }),
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder }),
    Markdown,
  ];
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn("size-8", active && "bg-accent text-foreground")}
    >
      {children}
    </Button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px bg-border" aria-hidden />;

function Toolbar({
  editor,
  locale,
  source,
  onToggleSource,
}: {
  editor: Editor;
  locale: string;
  source: boolean;
  onToggleSource: () => void;
}) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const [linking, setLinking] = useState<string>();
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      block: current.isActive("heading", { level: 2 })
        ? "h2"
        : current.isActive("heading", { level: 3 })
          ? "h3"
          : current.isActive("heading", { level: 4 })
            ? "h4"
            : "p",
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      code: current.isActive("code"),
      link: current.isActive("link"),
      bullet: current.isActive("bulletList"),
      ordered: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  const label = (key: MessageKey, values?: Record<string, string | number>) =>
    t(key, values);

  const setBlock = (value: string) => {
    if (value === "p") {
      chain().setParagraph().run();
    } else {
      chain()
        .toggleHeading({ level: Number(value.slice(1)) as 2 | 3 | 4 })
        .run();
    }
  };

  const applyLink = (event: FormEvent) => {
    event.preventDefault();
    const href = (linking ?? "").trim();
    if (!href) {
      chain().extendMarkRange("link").unsetLink().run();
    } else if (/^(https?:|mailto:|\/)/.test(href)) {
      chain().extendMarkRange("link").setLink({ href }).run();
    }
    setLinking(undefined);
  };

  return (
    <div className="sticky top-14 z-10 flex flex-wrap items-center gap-0.5 border-b bg-card/95 px-2 py-1.5 backdrop-blur">
      <NativeSelect
        value={state.block}
        onChange={(event) => setBlock(event.target.value)}
        disabled={source}
        className="mr-1 h-8 w-36 border-transparent shadow-none"
        aria-label={label("toolbar.paragraph")}
      >
        <option value="p">{label("toolbar.paragraph")}</option>
        <option value="h2">{label("toolbar.heading", { level: 2 })}</option>
        <option value="h3">{label("toolbar.heading", { level: 3 })}</option>
        <option value="h4">{label("toolbar.heading", { level: 4 })}</option>
      </NativeSelect>
      <ToolButton
        label={label("toolbar.bold")}
        active={state.bold}
        disabled={source}
        onClick={() => chain().toggleBold().run()}
      >
        <Bold />
      </ToolButton>
      <ToolButton
        label={label("toolbar.italic")}
        active={state.italic}
        disabled={source}
        onClick={() => chain().toggleItalic().run()}
      >
        <Italic />
      </ToolButton>
      <ToolButton
        label={label("toolbar.strike")}
        active={state.strike}
        disabled={source}
        onClick={() => chain().toggleStrike().run()}
      >
        <Strikethrough />
      </ToolButton>
      <ToolButton
        label={label("toolbar.code")}
        active={state.code}
        disabled={source}
        onClick={() => chain().toggleCode().run()}
      >
        <Code />
      </ToolButton>
      <ToolButton
        label={label("toolbar.link")}
        active={state.link}
        disabled={source}
        onClick={() =>
          setLinking(String(editor.getAttributes("link").href ?? ""))
        }
      >
        <Link2 />
      </ToolButton>
      <Divider />
      <ToolButton
        label={label("toolbar.bullet")}
        active={state.bullet}
        disabled={source}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List />
      </ToolButton>
      <ToolButton
        label={label("toolbar.ordered")}
        active={state.ordered}
        disabled={source}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered />
      </ToolButton>
      <ToolButton
        label={label("toolbar.quote")}
        active={state.quote}
        disabled={source}
        onClick={() => chain().toggleBlockquote().run()}
      >
        <Quote />
      </ToolButton>
      <Divider />
      <ToolButton
        label={label("toolbar.table")}
        disabled={source}
        onClick={() =>
          chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
        }
      >
        <Table />
      </ToolButton>
      <ToolButton
        label={label("toolbar.image")}
        disabled={source}
        onClick={() => setPicking(true)}
      >
        <ImagePlus />
      </ToolButton>
      <ToolButton
        label={label("toolbar.rule")}
        disabled={source}
        onClick={() => chain().setHorizontalRule().run()}
      >
        <Minus />
      </ToolButton>
      <Divider />
      <ToolButton
        label={label("toolbar.undo")}
        disabled={source || !state.canUndo}
        onClick={() => chain().undo().run()}
      >
        <Undo2 />
      </ToolButton>
      <ToolButton
        label={label("toolbar.redo")}
        disabled={source || !state.canRedo}
        onClick={() => chain().redo().run()}
      >
        <Redo2 />
      </ToolButton>
      <div className="flex-1" />
      <Button
        variant={source ? "secondary" : "ghost"}
        size="sm"
        onClick={onToggleSource}
        aria-pressed={source}
        title={label("editor.source")}
      >
        <Code2 />
        <span className="hidden sm:inline">
          {source ? label("editor.visual") : label("editor.source")}
        </span>
      </Button>

      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        locale={locale}
        onPick={(entry, text) => insertMedia(editor, entry, text)}
      />
      <Dialog
        open={linking !== undefined}
        onOpenChange={(open) => !open && setLinking(undefined)}
      >
        <DialogContent
          title={label("toolbar.link")}
          description={label("toolbar.linkPrompt")}
        >
          <form onSubmit={applyLink} className="flex gap-2">
            <Input
              autoFocus
              value={linking ?? ""}
              onChange={(event) => setLinking(event.target.value)}
              placeholder="https://"
            />
            <Button type="submit">OK</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Images become image nodes; PDF, GeoJSON and other files become links. */
export function insertMedia(
  editor: Editor,
  entry: MediaEntry,
  text: string,
  at?: number,
) {
  const content = isImage(entry)
    ? { type: "image", attrs: { src: entry.src, alt: text } }
    : {
        type: "text",
        text: text || entry.name,
        marks: [{ type: "link", attrs: { href: entry.src } }],
      };
  const chain = editor.chain().focus();
  if (at === undefined) {
    chain.insertContent(content).run();
  } else {
    chain.insertContentAt(at, content).run();
  }
}

/**
 * Visual Markdown editor. `onChange` only fires on real edits, so opening a
 * file never rewrites it.
 */
export function MarkdownEditor({
  value,
  onChange,
  locale,
}: {
  value: string;
  onChange: (markdown: string) => void;
  locale: string;
}) {
  const { t } = useI18n();
  const [source, setSource] = useState(false);
  const [text, setText] = useState(value);
  const { upload } = useUpload();
  /** Last markdown this editor reported, to tell our edits from outside ones. */
  const emitted = useRef(value);
  // Editor options are captured once: reach the latest upload through a ref.
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const editorRef = useRef<Editor | null>(null);

  /** Dropped or pasted files: upload, then insert where they landed. */
  const handleFiles = (files: FileList | undefined, at?: number) => {
    if (!files || files.length === 0) {
      return false;
    }
    void uploadRef.current(files).then((entries) => {
      const current = editorRef.current;
      if (!current) {
        return;
      }
      for (const entry of [...entries].reverse()) {
        insertMedia(current, entry, entry.alt[locale] ?? "", at);
      }
    });
    return true;
  };

  const editor = useEditor({
    extensions: createExtensions(t("editor.placeholder")),
    content: unwrapSoftBreaks(value),
    contentType: "markdown",
    immediatelyRender: true,
    editorProps: {
      attributes: {
        class: "tiptap prose-sm",
        lang: locale,
        spellcheck: "true",
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) {
          return false;
        }
        const at = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        })?.pos;
        if (handleFiles(event.dataTransfer?.files, at)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => handleFiles(event.clipboardData?.files),
    },
    onUpdate: ({ editor: current }) => {
      const markdown = tidyMarkdown(current.getMarkdown());
      emitted.current = markdown;
      onChange(markdown);
    },
  });

  editorRef.current = editor;

  // A body changed from outside (repo refresh, reload): show it without
  // reporting an edit. Our own edits come back equal to `emitted`.
  useEffect(() => {
    if (!editor || value === emitted.current) {
      return;
    }
    emitted.current = value;
    setText(value);
    editor.commands.setContent(unwrapSoftBreaks(value), {
      contentType: "markdown",
      emitUpdate: false,
    });
  }, [editor, value]);

  const toggleSource = () => {
    if (!editor) {
      return;
    }
    if (source) {
      editor.commands.setContent(unwrapSoftBreaks(text), {
        contentType: "markdown",
        emitUpdate: false,
      });
      emitted.current = text;
      onChange(text);
    } else {
      setText(tidyMarkdown(editor.getMarkdown()));
    }
    setSource(!source);
  };

  if (!editor) {
    return null;
  }
  return (
    <div className="rounded-xl border bg-card">
      <Toolbar
        editor={editor}
        locale={locale}
        source={source}
        onToggleSource={toggleSource}
      />
      {source ? (
        <Textarea
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            emitted.current = event.target.value;
            onChange(event.target.value);
          }}
          className="min-h-[420px] rounded-none rounded-b-xl border-0 font-mono text-[13px] leading-6 shadow-none focus-visible:ring-0"
          spellCheck={false}
          aria-label={t("editor.source")}
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  );
}
