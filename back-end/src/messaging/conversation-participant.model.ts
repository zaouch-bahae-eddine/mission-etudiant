import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({
    tableName: 'conversation_participants',
    timestamps: true,
    underscored: true,
    paranoid: true,
    updatedAt: false,
})
export class ConversationParticipant extends Model {
    @Column({ type: DataType.BIGINT, primaryKey: true, references: { model: 'conversations', key: 'id' } })
    declare conversationId: string;

    @Column({ type: DataType.BIGINT, primaryKey: true, references: { model: 'users', key: 'id' } })
    declare userId: string;

    @Column({ type: DataType.BIGINT, allowNull: true })
    declare lastReadMessageId: string | null;

    @Column({ type: DataType.DATE, allowNull: true })
    declare lastReadAt: Date | null;
}
