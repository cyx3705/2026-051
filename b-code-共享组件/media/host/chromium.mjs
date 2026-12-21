import {chromium} from 'playwright';
import {toolEnvironment} from '../../../../2026-052-NomosCore/b-缓存库/index.mjs';

// Playwright creates both profile and artifact directories in the parent process
// before the browser sees launch.env. Share the override across concurrent launches.
let pending=0, previous;
export async function launchChromium(options) {
  const env=toolEnvironment();
  if (!pending++) {
    previous=new Map(Object.keys(env).map(key=>[key,process.env[key]]));
    Object.assign(process.env,env);
  }
  try {
    return await chromium.launch(options);
  } finally {
    if (!--pending) for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
}
