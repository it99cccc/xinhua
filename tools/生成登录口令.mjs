// 更换系统登录账号密码：node 生成登录口令.mjs <账号> <密码>
// 把输出的三行替换到 prototype/src/auth.ts 顶部，然后重新构建发布。
import { createHash, randomBytes } from 'node:crypto';
const [account, password] = process.argv.slice(2);
if (!account || !password) { console.error('用法：node 生成登录口令.mjs <账号> <密码>'); process.exit(1); }
const salt = randomBytes(8).toString('hex');
const digest = createHash('sha256').update(`${salt}:${account}:${password}`).digest('hex');
console.log(`const SALT = '${salt}';\nconst ACCOUNT = '${account}';\nconst DIGEST = '${digest}';`);
