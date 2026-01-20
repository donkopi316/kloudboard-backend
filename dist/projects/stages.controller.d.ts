import { StagesService } from './stages.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
export declare class StagesController {
    private stagesService;
    constructor(stagesService: StagesService);
    getStages(projectId: string, req: any): Promise<{
        stages: any[];
    }>;
    createStage(projectId: string, req: any, createStageDto: CreateStageDto): Promise<{
        stage: any;
    }>;
    updateStage(projectId: string, stageId: string, req: any, updateStageDto: UpdateStageDto): Promise<{
        stage: any;
    }>;
    deleteStage(projectId: string, stageId: string, req: any): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=stages.controller.d.ts.map