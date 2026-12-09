import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({
    tableName: 'messages',
    timestamps: true,
    underscored: true,
    paranoid: true,
    updatedAt: false,
    indexes: [
        { name: 'idx_messages_history', fields: ['conversation_id', { name: 'id', order: 'DESC' }] },
    ],
})
export class Message extends Model {
    @Column({ type: DataType.BIGINT, primaryKey: true, autoIncrement: true })
    declare id: string;

    @Column({ type: DataType.BIGINT, allowNull: false, references: { model: 'conversations', key: 'id' } })
    declare conversationId: string;

    @Column({ type: DataType.BIGINT, allowNull: false, references: { model: 'users', key: 'id' } })
    declare senderId: string;

    @Column({ type: DataType.TEXT, allowNull: false })
    declare content: string;

    @Column({ type: DataType.DATE, field: 'updated_at', allowNull: true })
    declare updatedAt: Date | null;
}
