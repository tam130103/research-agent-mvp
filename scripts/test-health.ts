import 'dotenv/config';

interface HealthCheckTarget {
  name: string;
  url: string;
  expectedStatus: number;
}

const API_BASE = process.env.API_URL || 'http://localhost:8787';
const AGENT_BASE = process.env.AGENT_URL || `http://localhost:${process.env.PORT || 3001}`;

const targets: HealthCheckTarget[] = [
  {
    name: 'apps/api /health/live (Liveness)',
    url: `${API_BASE}/health/live`,
    expectedStatus: 200,
  },
  {
    name: 'apps/agent /health/live (Liveness)',
    url: `${AGENT_BASE}/health/live`,
    expectedStatus: 200,
  },
  {
    name: 'apps/api /health/ready (Readiness)',
    url: `${API_BASE}/health/ready`,
    expectedStatus: 200,
  },
  {
    name: 'apps/agent /health/ready (Readiness)',
    url: `${AGENT_BASE}/health/ready`,
    expectedStatus: 200, // or 503 if DB is down
  },
];

async function checkHealth(target: HealthCheckTarget): Promise<boolean> {
  console.log(`Checking ${target.name} at ${target.url}...`);
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(target.url, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' },
    });
    clearTimeout(timeoutId);

    const data: any = await response.json().catch(() => ({}));
    if (target.url.includes('/live')) {
      if (response.status === 200 && (data.status === 'alive' || data.ok)) {
        console.log(`✅ [${target.name}] Alive! (uptime: ${data.uptime ? Math.round(data.uptime) + 's' : 'ok'})`);
        return true;
      }
    } else if (target.url.includes('/ready')) {
      if (response.status === 200 && (data.ready || data.ok)) {
        console.log(`✅ [${target.name}] Ready! Services: ${JSON.stringify(data.services || {})}`);
        return true;
      } else {
        console.warn(`⚠️ [${target.name}] Status ${response.status} (Not fully ready): ${JSON.stringify(data.services || data)}`);
        return false;
      }
    }

    if (response.status === 200) {
      console.log(`✅ [${target.name}] Passed! Response: ${JSON.stringify(data)}`);
      return true;
    } else {
      console.error(`❌ [${target.name}] HTTP Status ${response.status}: ${JSON.stringify(data)}`);
      return false;
    }
  } catch (err: any) {
    console.error(`❌ [${target.name}] Connection error: ${err.message}`);
    return false;
  }
}

async function main() {
  console.log('====================================================');
  console.log('🩺 Research Intelligence Agent - Health Check Verifier');
  console.log('====================================================\n');

  let allPassed = true;
  for (const target of targets) {
    const passed = await checkHealth(target);
    if (!passed) allPassed = false;
    console.log('----------------------------------------------------');
  }

  console.log('\n====================================================');
  if (allPassed) {
    console.log('🎉 ALL HEALTH CHECKS PASSED SUCCESSFULLY (200 OK)');
  } else {
    console.log('⚠️ Some services could not be reached. Ensure servers are running:');
    console.log('   - Terminal 1: pnpm dev:api   (http://localhost:8787)');
    console.log('   - Terminal 2: pnpm dev:agent (http://localhost:3001)');
  }
  console.log('====================================================\n');

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal health check error:', err);
  process.exit(1);
});
