"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
const STORAGE_PER_ROLE = {
    owner: 10 * 1024 * 1024 * 1024,
    admin: 10 * 1024 * 1024 * 1024,
    freelancer: 4 * 1024 * 1024 * 1024,
    guest: 0,
};
const EXTRA_STORAGE_PACK = 1024 * 1024 * 1024 * 1024;
let StorageService = class StorageService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getStorageQuota(projectId, userId, accessToken) {
        try {
            const supabase = accessToken
                ? await this.supabaseService.getAuthenticatedClient(accessToken)
                : this.supabaseService.getClient();
            const { data: members, error: membersError } = await supabase
                .from('project_members')
                .select('role, role_tier')
                .eq('project_id', projectId);
            if (membersError) {
                return this.getDefaultQuota();
            }
            const teamCounts = {
                owners: 0,
                admins: 0,
                freelancers: 0,
                guests: 0,
            };
            (members || []).forEach((member) => {
                const role = member.role_tier || member.role || 'guest';
                if (role === 'owner' || role === 'Owner') {
                    teamCounts.owners++;
                }
                else if (role === 'admin' || role === 'Admin') {
                    teamCounts.admins++;
                }
                else if (role === 'freelancer' || role === 'Freelancer') {
                    teamCounts.freelancers++;
                }
                else {
                    teamCounts.guests++;
                }
            });
            if (teamCounts.owners === 0 && teamCounts.admins === 0 && teamCounts.freelancers === 0) {
                teamCounts.owners = 1;
            }
            let usedBytes = 0;
            try {
                const { data: files, error: filesError } = await supabase
                    .from('drive_files')
                    .select('size')
                    .eq('project_id', projectId);
                if (!filesError && files) {
                    usedBytes = files.reduce((total, file) => {
                        return total + (file.size || 0);
                    }, 0);
                }
            }
            catch (filesErr) {
            }
            let extraPacks = 0;
            try {
                const { data: packs, error: packsError } = await supabase
                    .from('storage_packs')
                    .select('count')
                    .eq('project_id', projectId)
                    .single();
                if (!packsError && packs) {
                    extraPacks = packs.count || 0;
                }
            }
            catch (packsErr) {
                extraPacks = 0;
            }
            const fromOwner = teamCounts.owners * STORAGE_PER_ROLE.owner;
            const fromAdmins = teamCounts.admins * STORAGE_PER_ROLE.admin;
            const fromFreelancers = teamCounts.freelancers * STORAGE_PER_ROLE.freelancer;
            const fromExtraPacks = extraPacks * EXTRA_STORAGE_PACK;
            const limit = fromOwner + fromAdmins + fromFreelancers + fromExtraPacks;
            const remaining = Math.max(0, limit - usedBytes);
            const percentUsed = limit > 0 ? Math.min(100, (usedBytes / limit) * 100) : 0;
            const quota = {
                limit,
                used: usedBytes,
                remaining,
                percentUsed,
                isBlocked: usedBytes >= limit,
                breakdown: {
                    fromOwner,
                    fromAdmins,
                    fromFreelancers,
                    fromExtraPacks,
                },
                extraPacks,
            };
            return { quota, teamCounts };
        }
        catch {
            return this.getDefaultQuota();
        }
    }
    getDefaultQuota() {
        const defaultLimit = 10 * 1024 * 1024 * 1024;
        return {
            quota: {
                limit: defaultLimit,
                used: 0,
                remaining: defaultLimit,
                percentUsed: 0,
                isBlocked: false,
                breakdown: {
                    fromOwner: defaultLimit,
                    fromAdmins: 0,
                    fromFreelancers: 0,
                    fromExtraPacks: 0,
                },
                extraPacks: 0,
            },
            teamCounts: {
                owners: 1,
                admins: 0,
                freelancers: 0,
                guests: 0,
            },
        };
    }
};
exports.StorageService = StorageService;
exports.StorageService = StorageService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], StorageService);
//# sourceMappingURL=storage.service.js.map