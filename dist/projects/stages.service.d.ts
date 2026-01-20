import { SupabaseService } from '../supabase/supabase.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
export declare class StagesService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    private verifyProjectAccess;
    getStages(projectId: string, userId: string): Promise<{
        stages: any[];
    }>;
    createStage(projectId: string, userId: string, createStageDto: CreateStageDto): Promise<{
        stage: any;
    }>;
    updateStage(projectId: string, stageId: string, userId: string, updateStageDto: UpdateStageDto): Promise<{
        stage: any;
    }>;
    deleteStage(projectId: string, stageId: string, userId: string): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=stages.service.d.ts.map