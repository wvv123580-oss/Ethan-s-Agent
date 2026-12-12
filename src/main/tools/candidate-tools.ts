import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import type { RegisteredTool } from './registry';
const exec = promisify(execFile);
export function candidateTools(root: string, allowed: string[], resolve: (name: string) => Promise<string>, signal: AbortSignal): RegisteredTool[] {
    const schema = (properties: Record<string, {
        type: string;
        description: string;
    }>, required: string[]) => ({ type: 'object' as const, properties, required });
    const text = async (name: string) => { const file = await resolve(name); const stat = await fs.stat(file); if (stat.size > 32000)
        throw new Error('文件超过 32KB'); return fs.readFile(file, 'utf8'); };
    return [
        { definition: { name: 'read_candidate', riskLevel: 'read', description: '读取候选工作区相对路径文本，不读取敏感路径。', parameters: schema({ path: { type: 'string', description: '相对路径' } }, ['path']) }, execute: async (args) => ({ output: await text(String(args.path)) }) },
        { definition: { name: 'search_candidate', riskLevel: 'read', description: '在候选工作区搜索固定文本，最多返回 60 处。', parameters: schema({ query: { type: 'string', description: '固定文本' } }, ['query']) }, execute: async (args) => { const query = String(args.query ?? ''); if (!query || query.length > 200)
                throw new Error('查询无效'); const names = (await exec('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, windowsHide: true, signal, maxBuffer: 1024 * 1024 })).stdout.split('\0').filter(Boolean); const hits: string[] = []; for (const name of names.slice(0, 2000)) {
                signal.throwIfAborted();
                if (hits.length >= 60)
                    break;
                try {
                    const content = await text(name);
                    content.split('\n').forEach((line, index) => { if (line.includes(query) && hits.length < 60)
                        hits.push(`${name}:${index + 1}: ${line.slice(0, 200)}`); });
                }
                catch { }
            } return { output: hits.join('\n') }; } },
        { definition: { name: 'write_candidate', riskLevel: 'write', description: '写入明确允许的候选文件。最终仍需返回该文件完整 JSON 补丁，不写主工作区。', parameters: schema({ path: { type: 'string', description: '允许路径' }, content: { type: 'string', description: '完整文本' } }, ['path', 'content']) }, execute: async (args) => { if (!allowed.includes(String(args.path)) || typeof args.content !== 'string' || args.content.length > 32000)
                throw new Error('修改超出范围'); const file = await resolve(String(args.path)); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, args.content, 'utf8'); return { output: '已修改候选文件；请在最终 JSON 补丁中返回完整内容' }; } },
        { definition: { name: 'check_candidate_syntax', riskLevel: 'read', description: '只解析允许的 JavaScript 文件语法，不运行项目脚本。完整测试需在主面板确认。', parameters: schema({ path: { type: 'string', description: '允许的 .js/.mjs/.cjs 路径' } }, ['path']) }, execute: async (args) => { const name = String(args.path); if (!allowed.includes(name) || !/\.(?:c|m)?js$/.test(name))
                throw new Error('仅支持允许的 JavaScript 文件'); const file = await resolve(name); try {
                const isElectron = Boolean(process.versions.electron);
                const runtimeBin = isElectron ? process.execPath : 'node';
                const result = await exec(runtimeBin, ['--check', file], {
                    cwd: root,
                    signal,
                    windowsHide: true,
                    timeout: 15000,
                    maxBuffer: 32000,
                    env: { ...process.env, NODE_OPTIONS: '', ...(isElectron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }
                });
                return { output: result.stdout || '语法检查通过' };
            }
            catch (e) {
                return { output: String(e), isError: true };
            } } }
    ];
}
