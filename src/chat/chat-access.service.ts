import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class ChatAccessService {
  constructor(private supabaseService: SupabaseService) { }

  async verifyProjectAccess(
    projectId: string,
    userId: string,
  ): Promise<{ isOwner: boolean; isMember: boolean }> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;

    if (isOwner) {
      return { isOwner: true, isMember: true };
    }

    const { data: member } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    return { isOwner: false, isMember: true };
  }
}
