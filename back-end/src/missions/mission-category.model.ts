import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({ tableName: 'mission_categories', timestamps: false, underscored: true })
export class MissionCategory extends Model {
    @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
    declare id: number;

    @Column({ type: DataType.STRING(50), allowNull: false, unique: 'unique_mission_category_name' })
    declare name: string;
}
