import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
    constructor(
        private readonly jwtService: JwtService,
        private readonly userService: UsersService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest();

        const authHeader = request.headers.authorization;
        const [type, token] = authHeader?.split(' ') ?? [];
        if (type !== 'Bearer' || !token) {
            throw new UnauthorizedException('Token manquant');
        }

        try {
            const payload = await this.jwtService.verifyAsync<{
                sub: number;
                type: string;
            }>(token);
            if (
                payload.type !== 'access' ||
                !Number.isSafeInteger(payload.sub) ||
                payload.sub <= 0
            ) {
                throw new UnauthorizedException();
            }

            const user = await this.userService.findOne(payload.sub);
            if (!user) throw new UnauthorizedException();
            request.user = user;
        } catch {
            throw new UnauthorizedException('Token invalide ou expiré');
        }

        return true;
    }
}
