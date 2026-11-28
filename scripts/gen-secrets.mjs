// VAPID 鍵と CRON_SECRET を作成して表示する（npm run gen:secrets）
// 表示された値は .env.local と Vercel / GitHub の設定にだけ貼り付けてください。
import { randomBytes } from "node:crypto";
import * as webpush from "web-push";

const vapid = webpush.generateVAPIDKeys();
const cron = randomBytes(32).toString("base64url");

console.log("NEXT_PUBLIC_VAPID_PUBLIC_KEY=" + vapid.publicKey);
console.log("VAPID_PRIVATE_KEY=" + vapid.privateKey);
console.log("CRON_SECRET=" + cron);
