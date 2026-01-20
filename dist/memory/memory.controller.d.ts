import { MemoryService } from './memory.service';
import { ApproveMemoryDto } from './dto/approve-memory.dto';
export declare class MemoryController {
    private memoryService;
    constructor(memoryService: MemoryService);
    getActiveMemories(req: any): Promise<{
        memories: any[];
    }>;
    getPendingMemories(req: any): Promise<{
        memories: any[];
    }>;
    deleteMemory(id: string, req: any): Promise<{
        success: boolean;
    }>;
    approveMemory(approveMemoryDto: ApproveMemoryDto, req: any): Promise<{
        success: boolean;
    }>;
    approveAllMemories(body: {
        projectId: string;
    }, req: any): Promise<{
        success: boolean;
        approved: number;
    }>;
}
//# sourceMappingURL=memory.controller.d.ts.map