import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { ReactNode, useId } from 'react';

export interface RichVar { key: string; help: string }
interface Props {
  /** Nombre accesible del área de escritura. */
  label: string;
  /** HTML del documento (el subconjunto que entiende el servidor). */
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  /** Datos que se pueden insertar con un clic, como {{fiscal}}. */
  vars?: RichVar[];
  hint?: ReactNode;
  /** Alto mínimo del área de escritura, en líneas aproximadas. */
  rows?: number;
}

const BTN = 'rte-btn';
function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`${BTN}${active ? ' is-active' : ''}`} aria-label={label} title={label} aria-pressed={active ?? false} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

function Toolbar({ editor, vars }: { editor: Editor; vars?: RichVar[] }) {
  const id = useId();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), quote: e.isActive('blockquote'),
      left: e.isActive({ textAlign: 'left' }), center: e.isActive({ textAlign: 'center' }), right: e.isActive({ textAlign: 'right' }), justify: e.isActive({ textAlign: 'justify' }),
      style: e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p',
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const setStyle = (v: string) => (v === 'p' ? run().setParagraph().run() : run().toggleHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run());
  return (
    <div className="rte-toolbar" role="toolbar" aria-label="Formato del texto">
      <div className="rte-group">
        <label htmlFor={`${id}-style`} className="sr-only">Estilo del párrafo</label>
        <select id={`${id}-style`} className="rte-select" value={s.style} onChange={(e) => setStyle(e.target.value)}>
          <option value="p">Párrafo</option><option value="h1">Título</option><option value="h2">Subtítulo</option><option value="h3">Encabezado</option>
        </select>
      </div>
      <div className="rte-group">
        <Tool label="Negrita" active={s.bold} onClick={() => run().toggleBold().run()}><strong>N</strong></Tool>
        <Tool label="Cursiva" active={s.italic} onClick={() => run().toggleItalic().run()}><em>K</em></Tool>
        <Tool label="Subrayado" active={s.underline} onClick={() => run().toggleUnderline().run()}><u>S</u></Tool>
        <Tool label="Tachado" active={s.strike} onClick={() => run().toggleStrike().run()}><s>T</s></Tool>
      </div>
      <div className="rte-group">
        <Tool label="Alinear a la izquierda" active={s.left} onClick={() => run().setTextAlign('left').run()}>⇤</Tool>
        <Tool label="Centrar" active={s.center} onClick={() => run().setTextAlign('center').run()}>↔</Tool>
        <Tool label="Alinear a la derecha" active={s.right} onClick={() => run().setTextAlign('right').run()}>⇥</Tool>
        <Tool label="Justificar" active={s.justify} onClick={() => run().setTextAlign('justify').run()}>☰</Tool>
      </div>
      <div className="rte-group">
        <Tool label="Lista con viñetas" active={s.bullet} onClick={() => run().toggleBulletList().run()}>• Lista</Tool>
        <Tool label="Lista numerada" active={s.ordered} onClick={() => run().toggleOrderedList().run()}>1. Lista</Tool>
        <Tool label="Cita" active={s.quote} onClick={() => run().toggleBlockquote().run()}>“ ”</Tool>
        <Tool label="Línea divisoria" onClick={() => run().setHorizontalRule().run()}>―</Tool>
        <Tool label="Línea de firma" onClick={() => run().insertContent('<p>______________________________</p>').run()}>Firma</Tool>
      </div>
      <div className="rte-group">
        <Tool label="Deshacer" disabled={!s.canUndo} onClick={() => run().undo().run()}>↶</Tool>
        <Tool label="Rehacer" disabled={!s.canRedo} onClick={() => run().redo().run()}>↷</Tool>
      </div>
      {!!vars?.length && (
        <div className="rte-group">
          <label htmlFor={`${id}-vars`} className="sr-only">Insertar un dato del expediente</label>
          <select id={`${id}-vars`} className="rte-select" value="" onChange={(e) => { if (e.target.value) run().insertContent(`{{${e.target.value}}}`).run(); }}>
            <option value="">Insertar dato…</option>
            {vars.map((v) => <option key={v.key} value={v.key}>{v.help}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

/**
 * Editor de texto con formato para los documentos y las plantillas: estilos de párrafo, negrita, cursiva, subrayado, tachado,
 * alineación, listas, citas, línea de firma y datos del expediente. Entrega HTML; el servidor lo sanea y lo dibuja en el PDF.
 */
export function RichTextEditor({ label, value, onChange, disabled = false, vars, hint, rows = 16 }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: false }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: value,
    editable: !disabled,
    editorProps: { attributes: { 'aria-label': label, 'aria-multiline': 'true', role: 'textbox', class: 'rte-content', style: `min-height:${rows * 1.6}rem` } },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  return (
    <div className={`rte${disabled ? ' is-disabled' : ''}`}>
      <span className="field-label">{label}</span>
      {editor && !disabled && <Toolbar editor={editor} vars={vars} />}
      <EditorContent editor={editor} />
      {hint && <p className="mt-1 text-sm text-[var(--color-muted)]">{hint}</p>}
    </div>
  );
}
