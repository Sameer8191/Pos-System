import { serwist } from "@serwist/next/config";

export default serwist({
  swSrc: "src/client/sw/sw.ts",
  swDest: "public/sw.js",
});
