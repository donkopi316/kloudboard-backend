import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class ScriptService {
  constructor(private readonly supabaseService: SupabaseService) {}

  async finalizeScript(
    scriptId: string,
    userId: string,
    accessToken?: string,
  ): Promise<{ quality_scores: { overall: number; clarity?: number; engagement?: number }; pending_memories?: number }> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: script, error: fetchError } = await supabase
      .from('scripts')
      .select('id, project_id')
      .eq('id', scriptId)
      .single();

    if (fetchError || !script) {
      throw new NotFoundException('Script not found');
    }

    await this.verifyProjectAccess(script.project_id, userId, supabase);

    const quality_scores = {
      overall: 7,
      clarity: 7,
      engagement: 7,
    };

    const { error: updateError } = await supabase
      .from('scripts')
      .update({
        finalized: true,
        finalized_at: new Date().toISOString(),
        quality_scores,
        analysis_completed: true,
      })
      .eq('id', scriptId);

    if (updateError) {
      throw new HttpException(
        updateError.message || 'Failed to finalize script',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      quality_scores,
      pending_memories: 0,
    };
  }

  async chatScript(
    _body: { scriptId: string; messages: Array<{ role: string; content: string }> },
    _userId: string,
    _accessToken?: string,
  ): Promise<never> {
    throw new HttpException(
      'Script AI (chat) is not yet configured on the backend. Set up an AI provider to enable this feature.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }

  async generateScript(
    _req: any,
    _userId: string,
    _accessToken?: string,
  ): Promise<never> {
    throw new HttpException(
      'Script generation is not yet configured on the backend. Set up an AI provider to enable this feature.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }

  async rewriteText(
    _req: any,
    _userId: string,
    _accessToken?: string,
  ): Promise<never> {
    throw new HttpException(
      'Text rewrite is not yet configured on the backend. Set up an AI provider to enable this feature.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }

  private async verifyProjectAccess(
    projectId: string,
    userId: string,
    supabase: any,
  ): Promise<void> {
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    if (project.user_id === userId) {
      return;
    }

    const { data: member, error: memberError } = await supabase
      .from('project_members')
      .select('*')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }
  }
}
