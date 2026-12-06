import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { RegisteredTool } from './registry';
const ignored = new Set(['.git', 'node_modules', 'dist', 'out', 'build', '.next', '.venv']);
export async function projectFiles(root: string, signal: AbortSignal) {
    const files: {
        file: string;
        text: string;
        version: string;
    }[] = [];
    let bytes = 0;
    const walk = async (dir: string) => { for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        signal.throwIfAborted();
        if (entry.isSymbolicLink() || ignored.has(entry.name) || entry.name.startsWith('.env'))
            continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory())
            await walk(file);
        else if (entry.isFile() && /\.(?:[cm]?[jt]sx?|py|rs|go|java|vue|svelte|json)$/.test(entry.name)) {
            if (files.length >= 2000)
                throw new Error('项目超过 2000 个可索引文件，请缩小工作区');
            const stat = await fs.stat(file);
            if (stat.size > 256000)
                continue;
            bytes += stat.size;
            if (bytes > 16 * 1024 * 1024)
                throw new Error('项目索引超过 16MB');
            const text = await fs.readFile(file, 'utf8');
            files.push({ file, text, version: crypto.createHash('sha256').update(text).digest('hex') });
        }
    } };
    await walk(root);
    return files;
}
export function createProjectIndexTool(): RegisteredTool {
    return {
        definition: { name: 'project_lookup', riskLevel: 'read', description: '按符号、引用或 import 依赖定位项目代码。JS/TS 使用 TypeScript 语言服务；其他文件明确回退文本匹配。每次读取当前文件版本，结果附 SHA256。', parameters: { type: 'object', properties: { query: { type: 'string', description: '符号名称或文本' }, action: { type: 'string', enum: ['symbols', 'references', 'dependencies'], description: '检索类型' }, file: { type: 'string', description: '引用或依赖查询的相对路径' } }, required: ['action', 'query'] } },
        execute: async (args, ctx) => {
            const ts = (await import('typescript')).default;
            if (!ctx.workspaceRoot)
                throw new Error('请先绑定工作区');
            const root = await fs.realpath(ctx.workspaceRoot), files = await projectFiles(root, ctx.signal), query = String(args.query ?? '');
            if (!query || query.length > 200)
                throw new Error('查询长度应为 1–200 字符');
            for (const f of files)
                f.file = f.file.split(path.sep).join('/');
            const sources = new Map(files.map(f => [f.file, f]));
            const service = ts.createLanguageService({ getCompilationSettings: () => ({ allowJs: true, checkJs: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true }), getScriptFileNames: () => files.filter(f => /\.[cm]?[jt]sx?$/.test(f.file)).map(f => f.file), getScriptVersion: f => sources.get(f)?.version ?? '', getScriptSnapshot: f => { const source = sources.get(f); return source ? ts.ScriptSnapshot.fromString(source.text) : undefined; }, getCurrentDirectory: () => root, getDefaultLibFileName: () => '', fileExists: f => sources.has(f), readFile: f => sources.get(f)?.text, readDirectory: () => [] });
            const output: {
                path: string;
                line: number;
                version: string;
                kind: string;
                text: string;
            }[] = [];
            const push = (file: string, start: number, kind: string) => { const f = sources.get(file); if (!f || output.length >= 100)
                return; const line = f.text.slice(0, start).split('\n').length; output.push({ path: path.relative(root, file), line, version: f.version, kind, text: f.text.split('\n')[line - 1]?.slice(0, 300) ?? '' }); };
            try {
                if (args.action === 'symbols')
                    for (const item of service.getNavigateToItems(query, 100))
                        push(item.fileName, item.textSpan.start, 'typescript-symbol');
                else if (args.action === 'references') {
                    const target = path.resolve(root, String(args.file ?? '')).split(path.sep).join('/');
                    const source = sources.get(target);
                    if (!source)
                        throw new Error('引用查询需要一个已索引的工作区文件');
                    // Prefer the first real Identifier token so comments/strings do not hijack reference lookup
                    let offset = -1;
                    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, source.text);
                    while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
                        if (scanner.getToken() === ts.SyntaxKind.Identifier && scanner.getTokenText() === query) {
                            offset = scanner.getTokenPos();
                            break;
                        }
                    }
                    if (offset < 0) {
                        offset = source.text.indexOf(query);
                    }
                    if (offset < 0)
                        throw new Error('目标文件未找到符号');
                    for (const group of service.findReferences(target, offset) ?? [])
                        for (const ref of group.references)
                            push(ref.fileName, ref.textSpan.start, 'typescript-reference');
                }
                else if (args.action === 'dependencies') {
                    const target = path.resolve(root, String(args.file ?? '')).split(path.sep).join('/'), source = sources.get(target);
                    if (!source)
                        throw new Error('依赖查询需要工作区文件');
                    const parsed = ts.preProcessFile(source.text, true, true);
                    for (const ref of parsed.importedFiles)
                        push(target, ref.pos, 'import: ' + ref.fileName);
                }
                else
                    throw new Error('未知查询类型');
                for (const f of files.filter(f => !/\.[cm]?[jt]sx?$/.test(f.file))) {
                    let pos = f.text.indexOf(query);
                    while (pos >= 0 && output.length < 100) {
                        push(f.file, pos, 'text-fallback');
                        pos = f.text.indexOf(query, pos + query.length);
                    }
                }
                return { output: JSON.stringify({ results: output, limit: 100, indexedFiles: files.length, limitations: '引用以目标文件中查询文本首次出现的位置定位；未加载依赖库和完整 tsconfig；结果需结合源码核对。' }) };
            }
            finally {
                service.dispose();
            }
        }
    };
}
