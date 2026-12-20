import { Button, Pagination, Space, Table, Typography, type TableColumnsType, type TableProps } from 'antd';
import type { AiPage } from '@/api/enterprise/aiTypes';

export default function AiTable<T extends object>({
  data,
  rows,
  columns,
  rowKey,
  page,
  pageSize = 20,
  onPage,
  loading,
  rowSelection,
  onChange
}: {
  data?: AiPage<T>;
  /** Let Table sort the complete local inventory before pagination. */
  rows?: T[];
  columns: TableColumnsType<T>;
  rowKey: string | ((row: T) => string);
  page: number;
  pageSize?: number;
  onPage: (page: number, pageSize: number) => void;
  loading?: boolean;
  rowSelection?: TableProps<T>['rowSelection'];
  onChange?: TableProps<T>['onChange'];
}) {
  return (
    <>
      <Table<T>
        rowKey={rowKey}
        dataSource={rows ?? data?.items ?? []}
        columns={columns}
        loading={loading}
        rowSelection={rowSelection}
        onChange={onChange}
        pagination={
          rows
            ? {
                current: Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))),
                pageSize,
                showSizeChanger: true,
                pageSizeOptions: [20, 50, 100],
                showTotal: total => `共 ${total} 条`,
                onChange: onPage
              }
            : false
        }
        size="small"
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: '暂无记录' }}
      />
      {!rows && (
        <Space wrap style={{ marginTop: 16 }}>
          {data?.total === null ? (
            <>
              <Button disabled={page <= 1} onClick={() => onPage(page - 1, pageSize)}>
                上一页
              </Button>
              <span>第 {page} 页</span>
              <Button disabled={data.items.length < pageSize} onClick={() => onPage(page + 1, pageSize)}>
                下一页
              </Button>
            </>
          ) : (
            <Pagination
              current={page}
              pageSize={pageSize}
              total={data?.total ?? 0}
              showSizeChanger
              pageSizeOptions={[20, 50, 100]}
              showTotal={total => `共 ${total} 条`}
              onChange={onPage}
            />
          )}
          {data && <Typography.Text type="secondary">截至 {data.asOf}</Typography.Text>}
        </Space>
      )}
    </>
  );
}
