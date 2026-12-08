import { createFileRoute } from '@tanstack/react-router';
import { handleCodeRelay } from '~/lib/code-relay';

/**
 * 注册脚本用 code 中继端点（自定义端点，非 OAuth 规范）。
 *
 * GET /get_callback?state=xxx   —— 注册脚本轮询领取，领取即删除（一次性）
 * POST /get_callback { state, code?, error?, error_description? }
 *                              —— callback 页转发回调结果（60s TTL）
 *
 * 独立于 OAuth 规范流程：authorize/token 端点仍是微软官方的，
 * 这里只是把浏览器收到的回调结果中转给无头注册脚本。
 */
export const Route = createFileRoute('/get_callback')({
    server: {
        handlers: {
            GET: ({ request }) => handleCodeRelay(request),
            POST: ({ request }) => handleCodeRelay(request)
        }
    }
});
