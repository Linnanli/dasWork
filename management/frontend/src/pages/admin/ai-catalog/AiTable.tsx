import { Button, Pagination, Space, Table, Typography, type TableColumnsType, type TableProps } from 'antd';
import type { AiPage } from '@/api/enterprise/aiTypes';

export default function AiTable<T extends object>({
  data,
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
        dataSource={data?.items ?? []}
        columns={columns}
        loading={loading}
        rowSelection={rowSelection}
        onChange={onChange}
        pagination={false}
        size="small"
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: '暂无记录' }}
      />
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
    </>
  );
}
