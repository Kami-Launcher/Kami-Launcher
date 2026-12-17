import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { PaletteConfig } from "../data/gameLauncherData";

interface MarkdownRendererProps {
  content: string;
  palette: PaletteConfig;
}

function renderInline(text: string): ReactNode[] {
  const tokens = text.split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((token, index) => {
    const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      return <a key={index} href={link[2]} target={link[2].startsWith("http") ? "_blank" : undefined} rel={link[2].startsWith("http") ? "noopener noreferrer" : undefined} className="font-semibold underline underline-offset-4 hover:opacity-75" style={{ color: "#6ce0b8" }}>{link[1]}</a>;
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      return <code key={index} className="px-1.5 py-0.5 rounded-md bg-[#2c2c2c] font-mono text-[13px] text-[#f5f5f5]">{token.slice(1, -1)}</code>;
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length >= 4) {
      return <strong key={index} className="font-semibold text-white">{renderInline(token.slice(2, -2))}</strong>;
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length >= 2) {
      return <em key={index} className="italic text-[#e5e5e5]">{renderInline(token.slice(1, -1))}</em>;
    }
    return <Fragment key={index}>{token}</Fragment>;
  });
}

function CodeFenceBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="my-6 rounded-[18px] bg-[#151517] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#1b1b1e] text-[11px] font-mono text-[#9a9a9a]">
        <span className="uppercase">{lang || "code"}</span>
        <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1.5 text-[#c8c8c8] hover:text-white transition-colors">
          {copied ? <><Check className="w-3.5 h-3.5" /><span>Copié</span></> : <><Copy className="w-3.5 h-3.5" /><span>Copier</span></>}
        </button>
      </div>
      <pre className="p-4 sm:p-5 overflow-x-auto font-mono text-[13px] leading-relaxed text-[#ececec]"><code>{code}</code></pre>
    </div>
  );
}

export function MarkdownRenderer({ content, palette }: MarkdownRendererProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) { codeLines.push(lines[index]); index += 1; }
      index += 1;
      blocks.push(<CodeFenceBlock key={`code-${index}`} code={codeLines.join("\n")} lang={lang} />);
      continue;
    }
    if (/^---+$/.test(line.trim())) { blocks.push(<hr key={`hr-${index}`} className="my-8 border-white/[0.08]" />); index += 1; continue; }
    if (line.startsWith("## ")) {
      blocks.push(<h2 key={`h2-${index}`} className="mt-10 mb-4 font-semibold text-[24px] sm:text-[30px] leading-[1.12] tracking-[-0.038em] text-[#f5f5f5]">{renderInline(line.slice(3))}</h2>);
      index += 1; continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(<h3 key={`h3-${index}`} className="mt-7 mb-3 font-semibold text-[19px] sm:text-[21px] leading-[1.2] tracking-[-0.025em] text-[#f5f5f5]">{renderInline(line.slice(4))}</h3>);
      index += 1; continue;
    }
    if (/^\d+\.\s/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\d+\.\s/.test(lines[index])) { items.push(<li key={index}>{renderInline(lines[index].replace(/^\d+\.\s/, ""))}</li>); index += 1; }
      blocks.push(<ol key={`ol-${index}`} className="my-5 ml-6 list-decimal space-y-2 text-[15px] sm:text-base leading-[1.75] text-[#c8c8c8] marker:text-[#6ce0b8]">{items}</ol>);
      continue;
    }
    if (/^[-*]\s/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^[-*]\s/.test(lines[index])) { items.push(<li key={index}>{renderInline(lines[index].replace(/^[-*]\s/, ""))}</li>); index += 1; }
      blocks.push(<ul key={`ul-${index}`} className="my-5 ml-6 list-disc space-y-2 text-[15px] sm:text-base leading-[1.75] text-[#c8c8c8] marker:text-[#6ce0b8]">{items}</ul>);
      continue;
    }
    if (line.startsWith("> ")) {
      blocks.push(<blockquote key={`quote-${index}`} className="my-6 border-l-2 pl-5 text-[#bdbdbd]" style={{ borderColor: palette.accentHex }}>{renderInline(line.slice(2))}</blockquote>);
      index += 1; continue;
    }
    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() && !lines[index].startsWith("## ") && !lines[index].startsWith("### ") && !lines[index].startsWith("> ") && !/^[-*]\s/.test(lines[index]) && !/^\d+\.\s/.test(lines[index]) && !lines[index].trim().startsWith("```") && !/^---+$/.test(lines[index].trim())) { paragraph.push(lines[index]); index += 1; }
    blocks.push(<p key={`p-${index}`} className="my-4 text-[15px] sm:text-base leading-[1.8] text-[#c8c8c8]">{renderInline(paragraph.join(" "))}</p>);
  }
  return <div className="prose-kami">{blocks}</div>;
}
