import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { type User } from '../users/user.model.js';

@Injectable()
export class StudentOwnerGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const { params, user } = context.switchToHttp().getRequest<{
            params: { id?: string; studentId?: string };
            user?: User;
        }>();
        if (!user || (params.studentId ?? params.id) !== String(user.id)) {
            throw new ForbiddenException();
        }
        return true;
    }
}
