//! Host composition only. System requests re-enter Interaction and ordinary input admission.
use ai_game_platform_api::accessibility::{Event,Frame,TextEntry};
#[derive(Default)]
pub(crate) struct State {pub bridge:Option<ai_game_platform_drivers::accessibility::Bridge>,pub language:String,pub error:Option<String>,pub rejected:u64}
impl State {
    pub fn clear(&mut self){if let Some(b)=&mut self.bridge{b.clear();}}
    pub fn retire(&mut self){if let Some(b)=&mut self.bridge{b.retire();}}
    pub fn report(&self)->serde_json::Value{
        let requested=if self.language.is_empty(){"und"}else{&self.language};let (language,fallback)=ai_game_core::accessibility::language(requested);
        serde_json::json!({"version":"accessibility-tree/1","bridge":self.bridge.as_ref().map(|b|b.report()),"supported":ai_game_platform_drivers::accessibility::supported(),"language":language,"requestedLanguage":requested,"languageFallback":fallback,"error":self.error,"rejected":self.rejected})
    }
}
impl crate::GameHost {
    pub(crate) fn sync_accessibility(&mut self){
        if self.accessibility.bridge.is_none(){return;}
        if self.application.is_closed() || self.exit_requested || self.application.cancel_requested_at().is_some() || self.application.replacement.failure().is_some() || self.application.lifecycle.blocked(){self.accessibility.clear();return;}
        let events=self.accessibility.bridge.as_mut().unwrap().drain();
        for event in events{
            let result=(||->Result<(),String>{match event{
                Event::Ui(request)=>{
                    self.view.ui.as_mut().ok_or("ACCESSIBILITY_UI_MISSING")?.accessible_focus(&request)?;
                    self.native_display_schedule.changed();
                    self.release_text_focus();
                    if request.action==ai_game_core::accessibility::Action::Activate{self.route_native_ui(ai_game_ui::interaction::Input::Confirm)?;}
                },
                Event::TextFocus=>{
                    if self.view.text_entry.is_none(){return Err("ACCESSIBILITY_TEXT_MISSING".into());}
                    self.route_native_ui(ai_game_ui::interaction::Input::Blur)?;self.release_player_focus();self.acquire_text_focus();
                }
            }Ok(())})();
            if let Err(error)=result{self.accessibility.rejected+=1;self.accessibility.error=Some(error);}else if let Some(window)=&self.window{window.focus_window();}
        }
        let (_,scale)=self.view.viewport();
        let frame=Frame{title:self.package.project.name.clone(),language:if self.accessibility.language.is_empty(){"und".into()}else{self.accessibility.language.clone()},tree:self.view.ui.as_ref().and_then(|u|u.accessibility()),text:self.view.text_entry.as_ref().map(|t|TextEntry{value:t.document.text().into(),focused:t.input.ticket().is_some(),bounds:t.candidate()}),scale};
        if let Err(error)=self.accessibility.bridge.as_mut().unwrap().publish(frame){self.accessibility.clear();self.accessibility.error=Some(error);}
    }
}
