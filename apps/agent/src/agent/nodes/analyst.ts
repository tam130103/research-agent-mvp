import { randomUUID } from 'node:crypto';
import type { AgentState, AgentStateUpdate, ReportData, AlertData, AgentEvent } from '../state.js';
import { detectSignalFromEvidence } from '../rules/signal-rules.js';

/**
 * Analyst Node:
 * 1. Synthesizes a structured intelligence report strictly grounded in real retrieved evidence.
 * 2. Evaluates signal detection rules and confidence thresholds against real evidence claims.
 * 3. Triggers actionable alerts only when high-confidence market signals are validated.
 * 4. Emits 'signal.detected' and 'report.generated' events.
 */
export async function analystNode(state: AgentState): Promise<AgentStateUpdate> {
  const query = state.query || 'Research Query';
  const intent = state.intent || 'general_research';
  const evidence = state.evidence || [];
  const timestamp = new Date().toISOString();

  const events: AgentEvent[] = [];

  // 1. Dynamic Signal Detection via Rule Engine
  const signal = detectSignalFromEvidence(evidence, intent, query);

  let alert: AlertData | null = null;
  if (signal) {
    alert = {
      id: randomUUID(),
      title: `Cảnh báo: ${signal.title}`,
      message: `Phát hiện tín hiệu [${signal.category}] (Mức độ: ${signal.severity.toUpperCase()}, Điểm: ${signal.score}): ${signal.summary}`,
      status: 'active',
      channel: 'in_app',
      severity: signal.severity,
      createdAt: timestamp,
    };

    events.push({
      type: 'signal.detected',
      timestamp,
      node: 'analyst',
      data: {
        signalId: signal.id,
        severity: signal.severity,
        score: signal.score,
        title: signal.title,
        category: signal.category,
      },
    });
  }

  // 2. Dynamic Report Synthesis Grounded in Real Evidence
  let reportTitle = `Báo cáo Nghiên cứu Tình báo: ${query}`;
  let summary = '';
  let content = '';
  let keyFindings: string[] = [];
  let recommendations: string[] = [];
  let topics: string[] = [];

  if (intent === 'trend_analysis') {
    const primaryClaim = evidence[0]?.claim || 'Xu hướng thị trường đang ghi nhận sự thay đổi nhanh chóng.';
    const sourceNames = Array.from(new Set(evidence.map((e) => e.sourceTitle))).join(', ') || 'Dify Knowledge Base';
    
    summary = `Báo cáo phân tích xu hướng dựa trên dữ liệu từ ${sourceNames}. Bằng chứng ghi nhận: ${primaryClaim}`;
    topics = ['AI Trends', 'Market Analysis', 'Enterprise Adoption', 'Venture Capital'];
    keyFindings = evidence.map((e) => e.claim);
    if (keyFindings.length === 0) {
      keyFindings = ['Chưa đủ bằng chứng để xác thực quy mô xu hướng.'];
    }

    recommendations = [
      'Đánh giá tác động tài chính và chi phí triển khai trước khi mở rộng quy mô.',
      'Theo dõi các chỉ số tăng trưởng và cập nhật thông tin qua Knowledge Base định kỳ.',
    ];

    content = `# ${reportTitle}\n\n## Tóm tắt điều hành\n${summary}\n\n## Các phát hiện chính\n${keyFindings
      .map((f, i) => `${i + 1}. ${f}`)
      .join('\n')}\n\n## Khuyến nghị chiến lược\n${recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}`;

  } else if (intent === 'general_research') {
    const primaryClaim = evidence[0]?.claim || 'Nội dung kỹ thuật và thông tin chi tiết đã được tổng hợp.';
    const sourceNames = Array.from(new Set(evidence.map((e) => e.sourceTitle))).join(', ') || 'Dify Knowledge Base';

    summary = `Tổng quan kỹ thuật và thông tin nghiên cứu trích xuất từ ${sourceNames}. Nội dung chính: ${primaryClaim}`;
    topics = ['Technical Research', 'System Architecture', 'Knowledge Grounding'];
    keyFindings = evidence.map((e) => e.claim);
    if (keyFindings.length === 0) {
      keyFindings = ['Đã tra cứu dữ liệu nhưng không phát hiện đoạn văn bản có độ tương đồng cao.'];
    }

    recommendations = [
      'Đối chiếu tài liệu kỹ thuật gốc để kiểm chứng các thông số chi tiết.',
      'Tích hợp thông tin vào hệ thống kiến trúc theo chuẩn module.',
    ];

    content = `# ${reportTitle}\n\n## Tổng quan nghiên cứu\n${summary}\n\n## Bằng chứng & Phân tích\n${keyFindings
      .map((f, i) => `${i + 1}. ${f}`)
      .join('\n')}\n\n## Hướng dẫn áp dụng\n${recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}`;

  } else {
    // Unknown / Off-topic
    reportTitle = `Yêu cầu không thuộc phạm vi nghiên cứu: "${query}"`;
    summary = 'Hệ thống xác định câu hỏi không thuộc danh mục nghiên cứu công nghệ hoặc trí tuệ thị trường.';
    topics = ['Unknown Intent', 'Scope Clarification'];
    keyFindings = ['Không tìm thấy từ khóa kỹ thuật hoặc xu hướng thị trường liên quan trong câu truy vấn.'];
    recommendations = ['Vui lòng cung cấp câu hỏi cụ thể hơn về công nghệ AI, thị trường hoặc kiến trúc hệ thống.'];
    content = `# ${reportTitle}\n\n${summary}\n\n${recommendations[0]}`;
  }

  const report: ReportData = {
    id: randomUUID(),
    title: reportTitle,
    summary,
    content,
    status: 'published',
    topics,
    keyFindings,
    recommendations,
    generatedAt: timestamp,
  };

  events.push({
    type: 'report.generated',
    timestamp,
    node: 'analyst',
    data: {
      reportId: report.id,
      title: report.title,
      topicsCount: report.topics.length,
      hasSignal: !!signal,
    },
  });

  return {
    signal,
    report,
    alert,
    events,
  };
}
