import { Alert, Button, Card, Empty, Flex, List, Space, Spin, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { hub, type ScanResult, type Submission } from '@/api/enterprise/skillsHub';
import { errorText } from '@/api/enterprise/request';

export default function ScanPanel({ row, onPublished }: { row: Submission; onPublished: () => void }) {
  const [result, setResult] = useState<ScanResult>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState({ rescan: false });
  const scan = result?.scan;
  const report = scan?.report;
  const running = scan?.status === 'running';
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const check = async (first: boolean) => {
      try {
        let response = await hub.scan(row.id);
        if (!live) return;
        if (first && response.configured && (!response.scan || (attempt.rescan && response.scan.status !== 'running'))) {
          response = await hub.start(row);
        }
        if (!live) return;
        setResult(response);
        if (response.scan?.status === 'running') timer = window.setTimeout(() => void check(false), 2000);
      } catch (failure) {
        if (live) setError(errorText(failure));
      }
    };
    void check(true);
    return () => { live = false; window.clearTimeout(timer); };
  }, [row, attempt]);
  const approve = async () => {
    if (!scan || !result?.passed || busy || error) return;
    setBusy(true);
    try { await hub.approve(row, scan); onPublished(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  return <Card size="small" title="安全扫描" extra={<Tag> NVIDIA SkillSpector </Tag>}>
    <Flex vertical gap={14}>
      {error ? <Alert type="error" showIcon title={error} /> :
        !result || running ? <Space><Spin size="small" />{running ? '正在扫描，请稍候…' : '正在读取扫描状态…'}</Space> :
        !result.configured ? <Alert type="warning" showIcon title="尚未配置扫描服务，无法发布" /> :
        scan?.status === 'failed' ? <Alert type="error" showIcon title={scan.error || '扫描失败'} /> :
        <Alert type={result.passed ? 'success' : 'warning'} showIcon
          title={result.passed ? '扫描通过，等待确认发布' : '检测到风险或扫描不完整，无法发布'} />}
      {report && <>
        <Space wrap>
          <Tag color={result?.passed ? 'green' : 'orange'}>风险分 {report.risk_score}</Tag>
          <Tag>{report.scan_mode === 'static+llm' ? '静态 + LLM 增强' : '静态扫描'}</Tag>
          <Typography.Text type="secondary">扫描器 {report.scanner_version} · {report.findings.length} 条发现</Typography.Text>
        </Space>
        {!report.complete && <Alert type="warning" title="扫描未覆盖全部内容，请核对以下限制并修正后重新扫描" />}
        {report.limitations?.map((text, index) => <Alert key={index} type="warning" title={text} />)}
        <List size="small" dataSource={report.findings} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未发现风险项" /> }}
          renderItem={finding => <List.Item>
            <Flex vertical gap={5}>
              <div><Tag color="red">{finding.severity}</Tag>{finding.rule_id} · {finding.message}</div>
              <Typography.Text code>{finding.file}{finding.start_line ? ' 第 ' + finding.start_line + ' 行' : ''}</Typography.Text>
              {finding.remediation && <div>修复建议　{finding.remediation}</div>}
            </Flex>
          </List.Item>} />
        <Typography.Text type="secondary" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>SHA-256　{scan?.archive_sha256}</Typography.Text>
      </>}
      <Flex justify="end" gap={10}>
        {(error || (result && !running)) && <Button disabled={busy} onClick={() => {
          setResult(undefined); setError(''); setAttempt({ rescan: !error && !!result?.configured });
        }}>{error || !result?.configured ? '重试' : '重新扫描'}</Button>}
        <Button type="primary" disabled={!result?.passed || !!error || running} loading={busy} onClick={() => void approve()}>确认发布</Button>
      </Flex>
    </Flex>
  </Card>;
}
